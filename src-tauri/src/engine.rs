//! Starts the Node.js engine and passes requests to it, one JSON line each.

use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::Deserialize;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        Arc, Condvar, Mutex, MutexGuard,
        mpsc::{Sender, channel},
    },
    time::{Duration, Instant},
};
use tauri::http::Request;

pub struct Reply {
    pub status: u16,
    pub headers: HashMap<String, String>,
    pub body: Vec<u8>,
}
#[derive(Deserialize)]
struct Line {
    id: Option<u64>,
    #[serde(default)]
    status: u16,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    body: String,
    #[serde(default)]
    ready: bool,
    failed: Option<String>,
}
#[derive(Clone)]
enum State {
    Starting,
    Ready,
    Failed(String),
}
struct Inner {
    state: State,
    child: Option<Child>,
    input: Option<ChildStdin>,
    waiting: HashMap<u64, Sender<Reply>>,
    next: u64,
    /// Counts starts, so a late message from an old engine is ignored.
    run: u64,
}
pub struct Engine {
    folder: PathBuf,
    version: String,
    inner: Mutex<Inner>,
    changed: Condvar,
}

/// Node cannot load modules from Windows' long form of a path.
fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest),
        _ => path.to_path_buf(),
    }
}

impl Engine {
    pub fn start(folder: PathBuf, version: String) -> Arc<Self> {
        let engine = Arc::new(Self {
            folder: plain(&folder),
            version,
            inner: Mutex::new(Inner {
                state: State::Starting,
                child: None,
                input: None,
                waiting: HashMap::new(),
                next: 0,
                run: 0,
            }),
            changed: Condvar::new(),
        });
        engine.launch();
        engine
    }
    fn lock(&self) -> MutexGuard<'_, Inner> {
        // A panic elsewhere must not take the questions out of reach.
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn launch(self: &Arc<Self>) {
        let mut inner = self.lock();
        inner.run += 1;
        inner.state = State::Starting;
        let run = inner.run;
        match self.command().and_then(|mut c| c.spawn()) {
            Ok(mut child) => {
                inner.input = child.stdin.take();
                let output = child.stdout.take();
                inner.child = Some(child);
                drop(inner);
                let engine = Arc::clone(self);
                std::thread::spawn(move || {
                    if let Some(output) = output {
                        for line in BufReader::new(output).lines().map_while(Result::ok) {
                            engine.receive(run, &line);
                        }
                    }
                    engine.ended(run);
                });
            }
            Err(e) => {
                inner.state = State::Failed(e.to_string());
                self.changed.notify_all();
            }
        }
    }
    fn command(&self) -> std::io::Result<Command> {
        let here = plain(&std::env::current_exe()?);
        let name = format!("nullpointer-engine{}", std::env::consts::EXE_SUFFIX);
        let mut command = Command::new(here.with_file_name(name));
        command
            .arg(self.folder.join("server").join("desktop.mjs"))
            .env("NULLPOINTER_VERSION", &self.version)
            .env_remove("NODE_OPTIONS")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        // An AppImage points programs at its own libraries. The engine starts
        // Claude Code, Codex, Hugo and the browser, which need the system's.
        if std::env::var_os("APPIMAGE").is_some() {
            for (name, _) in std::env::vars_os() {
                let text = name.to_string_lossy();
                if text == "LD_LIBRARY_PATH"
                    || [
                        "GTK_",
                        "GDK_",
                        "GIO_",
                        "GSETTINGS_",
                        "GST_",
                        "PYTHON",
                        "PERL",
                    ]
                    .iter()
                    .any(|p| text.starts_with(p))
                {
                    command.env_remove(&name);
                }
            }
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        Ok(command)
    }
    fn receive(&self, run: u64, text: &str) {
        let Ok(line) = serde_json::from_str::<Line>(text) else {
            return;
        };
        let mut inner = self.lock();
        if inner.run != run {
            return;
        }
        if let Some(id) = line.id {
            if let Some(sender) = inner.waiting.remove(&id) {
                let _ = sender.send(Reply {
                    status: line.status,
                    headers: line.headers,
                    body: STANDARD.decode(line.body).unwrap_or_default(),
                });
            }
            return;
        }
        if line.ready {
            inner.state = State::Ready;
        } else if let Some(reason) = line.failed {
            inner.state = State::Failed(reason);
        }
        self.changed.notify_all();
    }
    fn ended(&self, run: u64) {
        let mut inner = self.lock();
        if inner.run != run {
            return;
        }
        if !matches!(inner.state, State::Failed(_)) {
            inner.state = State::Failed("the engine stopped".into());
        }
        inner.input = None;
        // Dropping the senders tells every waiting request that no reply comes.
        inner.waiting.clear();
        if let Some(mut child) = inner.child.take() {
            let _ = child.wait();
        }
        self.changed.notify_all();
    }
    /// Waits for the first start. After that it returns at once.
    pub fn wait(&self) -> Result<(), String> {
        let limit = Duration::from_secs(60);
        let (inner, _) = self
            .changed
            .wait_timeout_while(self.lock(), limit, |i| matches!(i.state, State::Starting))
            .unwrap_or_else(|e| e.into_inner());
        match &inner.state {
            State::Ready => Ok(()),
            State::Starting => Err("the engine took too long to start".into()),
            State::Failed(reason) => Err(reason.clone()),
        }
    }
    pub fn restart(self: &Arc<Self>) {
        if matches!(self.lock().state, State::Failed(_)) {
            self.launch();
        }
    }
    pub fn ask(&self, request: &Request<Vec<u8>>) -> Option<Reply> {
        self.wait().ok()?;
        let headers: HashMap<_, _> = request
            .headers()
            .iter()
            // The engine sets the host. The origin is this window by design.
            .filter(|(name, _)| !matches!(name.as_str(), "host" | "origin" | "referer"))
            .filter_map(|(name, value)| Some((name.as_str(), value.to_str().ok()?)))
            .collect();
        let (sender, receiver) = channel();
        {
            let mut inner = self.lock();
            inner.next += 1;
            let id = inner.next;
            let url = request.uri().path_and_query().map_or("/", |p| p.as_str());
            let mut line = serde_json::json!({
                "id": id,
                "method": request.method().as_str(),
                "url": url,
                "headers": headers,
                "body": STANDARD.encode(request.body()),
            })
            .to_string();
            line.push('\n');
            inner.waiting.insert(id, sender);
            let input = inner.input.as_mut()?;
            input.write_all(line.as_bytes()).ok()?;
            input.flush().ok()?;
        }
        receiver.recv().ok()
    }
    /// Closing the pipe asks the engine to save and leave.
    pub fn stop(&self) {
        let child = {
            let mut inner = self.lock();
            inner.run += 1;
            inner.input = None;
            inner.child.take()
        };
        let Some(mut child) = child else { return };
        let limit = Instant::now() + Duration::from_secs(5);
        while Instant::now() < limit {
            if !matches!(child.try_wait(), Ok(None)) {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_windows_paths_become_plain() {
        assert_eq!(plain(Path::new(r"\\?\C:\a b")), PathBuf::from(r"C:\a b"));
        assert_eq!(plain(Path::new("/usr/lib")), PathBuf::from("/usr/lib"));
        let share = r"\\?\UNC\server\share";
        assert_eq!(plain(Path::new(share)), PathBuf::from(share));
    }
    #[test]
    fn a_missing_engine_is_reported_and_answers_nothing() {
        let engine = Engine::start(PathBuf::from("nowhere"), "1".into());
        assert!(engine.wait().is_err());
        let request = Request::builder()
            .uri("/api/session")
            .body(Vec::new())
            .unwrap();
        assert!(engine.ask(&request).is_none());
        engine.stop();
    }
}
