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
    body: Option<String>,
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
        let engine = Self::new(folder, version);
        engine.launch(engine.command());
        engine
    }
    fn new(folder: PathBuf, version: String) -> Arc<Self> {
        Arc::new(Self {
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
        })
    }
    fn lock(&self) -> MutexGuard<'_, Inner> {
        // A panic elsewhere must not take the questions out of reach.
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn launch(self: &Arc<Self>, command: std::io::Result<Command>) {
        let mut inner = self.lock();
        if inner.run != 0 && !matches!(inner.state, State::Failed(_)) {
            return;
        }
        inner.run += 1;
        inner.state = State::Starting;
        let run = inner.run;
        match command.and_then(|mut c| c.stdin(Stdio::piped()).stdout(Stdio::piped()).spawn()) {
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
        let parsed = serde_json::from_str::<Line>(text);
        let mut inner = self.lock();
        if inner.run != run {
            return;
        }
        let Ok(line) = parsed else {
            // Recover the ID even when another field has the wrong type.
            // With no usable ID we cannot tell which caller lost its reply.
            #[derive(Deserialize)]
            struct Envelope {
                id: u64,
            }
            if let Ok(envelope) = serde_json::from_str::<Envelope>(text) {
                inner.waiting.remove(&envelope.id);
            } else {
                inner.waiting.clear();
            }
            return;
        };
        if let Some(id) = line.id {
            if let Some(sender) = inner.waiting.remove(&id)
                && (100..=599).contains(&line.status)
                && let Some(encoded) = line.body
                && let Ok(body) = STANDARD.decode(encoded)
            {
                let _ = sender.send(Reply {
                    status: line.status,
                    headers: line.headers,
                    body,
                });
            }
            return;
        }
        if line.ready {
            inner.state = State::Ready;
        } else if let Some(reason) = line.failed {
            inner.state = State::Failed(reason);
            inner.waiting.clear();
        } else {
            inner.waiting.clear();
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
        let child = inner.child.take();
        self.changed.notify_all();
        drop(inner);
        if let Some(mut child) = child {
            let _ = child.wait();
        }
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
            self.launch(self.command());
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
            let input = inner.input.as_mut()?;
            input.write_all(line.as_bytes()).ok()?;
            input.flush().ok()?;
            // The reader takes the same lock, so it cannot overtake registration.
            inner.waiting.insert(id, sender);
        }
        receiver.recv().ok()
    }
    /// Closing the pipe asks the engine to save and leave.
    pub fn stop(&self) {
        let child = {
            let mut inner = self.lock();
            inner.run += 1;
            inner.state = State::Failed("the engine stopped".into());
            inner.waiting.clear();
            self.changed.notify_all();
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
    use std::sync::mpsc::TryRecvError;

    fn fixture(script: &str) -> Arc<Engine> {
        let engine = Engine::new("unused".into(), "1".into());
        let mut command = Command::new("node");
        command.env_remove("NODE_OPTIONS").args(["-e", script]);
        engine.launch(Ok(command));
        engine
    }

    #[test]
    fn round_trip_preserves_binary_data_and_strips_browser_routing_headers() {
        let engine = fixture(
            r#"
            console.log(JSON.stringify({ready:true}));
            require('node:readline').createInterface({input:process.stdin}).on('line', line => {
                const {id,method,url,headers,body}=JSON.parse(line);
                console.log(JSON.stringify({id,status:201,headers:{...headers,method,url},body}));
            });"#,
        );
        let request = Request::builder()
            .method("POST")
            .uri("/api/upload?q=a%20b")
            .header("Host", "wrong")
            .header("Origin", "wrong")
            .header("Referer", "wrong")
            .header("X-NullPointer", "session")
            .body(vec![0, 10, 13, 255])
            .unwrap();
        let reply = engine.ask(&request).unwrap();
        engine.stop();
        assert_eq!(reply.status, 201);
        assert_eq!(reply.body, request.body().as_slice());
        assert_eq!(
            reply.headers,
            HashMap::from([
                ("method".into(), "POST".into()),
                ("url".into(), "/api/upload?q=a%20b".into()),
                ("x-nullpointer".into(), "session".into()),
            ])
        );
    }

    #[test]
    fn child_exit_during_a_request_unblocks_the_caller() {
        let engine = fixture(
            r#"
            console.log(JSON.stringify({ready:true}));
            process.stdin.once('data',()=>process.exit(3));"#,
        );
        engine.wait().unwrap();
        let (tx, rx) = channel();
        let caller = engine.clone();
        std::thread::spawn(move || {
            let _ = tx.send(caller.ask(&Request::new(Vec::new())).is_none());
        });
        let result = rx.recv_timeout(Duration::from_secs(10));
        engine.stop();
        assert_eq!(result, Ok(true));
    }

    #[test]
    fn startup_error_survives_eof_and_old_messages_cannot_break_a_retry() {
        let engine = fixture(r#"console.log(JSON.stringify({failed:"in-use"}));"#);
        assert_eq!(engine.wait().unwrap_err(), "in-use");
        engine.ended(1);
        assert_eq!(engine.wait().unwrap_err(), "in-use");
        let mut command = Command::new("node");
        command.env_remove("NODE_OPTIONS").args([
            "-e",
            r#"console.log('{"ready":true}'); process.stdin.resume();"#,
        ]);
        engine.launch(Ok(command));
        engine.wait().unwrap();
        engine.receive(1, r#"{"failed":"stale"}"#);
        engine.ended(1);
        assert!(engine.wait().is_ok());
        engine.stop();
    }

    fn pending(engine: &Engine, id: u64) -> std::sync::mpsc::Receiver<Reply> {
        let (tx, rx) = channel();
        engine.lock().waiting.insert(id, tx);
        rx
    }

    #[test]
    fn shutdown_releases_waiters_even_when_the_reader_exits_late() {
        let engine = Engine::start("nowhere".into(), "1".into());
        engine.receive(1, r#"{"ready":true}"#);
        let rx = pending(&engine, 1);
        engine.stop();
        engine.ended(1);
        assert!(matches!(rx.try_recv(), Err(TryRecvError::Disconnected)));
        assert!(engine.wait().is_err());
    }

    #[test]
    fn invalid_base64_is_not_a_successful_empty_response() {
        let engine = Engine::start("nowhere".into(), "1".into());
        let rx = pending(&engine, 7);
        engine.receive(1, r#"{"id":7,"status":200,"body":"%%%"}"#);
        assert!(matches!(rx.try_recv(), Err(TryRecvError::Disconnected)));
    }

    #[test]
    fn unusable_replies_never_leave_a_caller_waiting() {
        let engine = Engine::start("nowhere".into(), "1".into());
        for text in [
            r#"{"id":7,"status":200}"#,
            r#"{"id":7,"status":999,"body":""}"#,
            r#"{"id":7,"body":""}"#,
            "{",
            "{}",
        ] {
            let rx = pending(&engine, 7);
            engine.receive(1, text);
            assert!(
                matches!(rx.try_recv(), Err(TryRecvError::Disconnected)),
                "{text}"
            );
        }
    }

    #[test]
    fn bad_fields_release_only_the_request_they_belong_to() {
        let engine = Engine::start("nowhere".into(), "1".into());
        let bad = pending(&engine, 8);
        let good = pending(&engine, 9);
        engine.receive(1, r#"{"id":8,"status":"broken","body":""}"#);
        assert!(matches!(bad.try_recv(), Err(TryRecvError::Disconnected)));
        engine.receive(1, r#"{"id":9,"status":204,"body":""}"#);
        assert_eq!(good.try_recv().unwrap().status, 204);
    }

    #[test]
    fn lost_input_does_not_leave_a_pending_request() {
        let engine = Engine::start("nowhere".into(), "1".into());
        engine.receive(1, r#"{"ready":true}"#);
        assert!(engine.ask(&Request::new(Vec::new())).is_none());
        assert!(engine.lock().waiting.is_empty());
    }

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
