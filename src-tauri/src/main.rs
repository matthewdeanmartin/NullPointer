#![forbid(unsafe_code)]
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! A window around the NullPointer engine.
//!
//! The window loads its pages from this program and sends its requests to the
//! engine, a Node.js process, through a pipe. There is no web server and no
//! open port. The page has no access to Tauri commands, because none exist.

mod engine;

use engine::{Engine, Reply};
use std::sync::Arc;
use tauri::{
    AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder,
    http::{Request, Response, StatusCode, header},
    webview::NewWindowResponse,
};
use tauri_plugin_opener::OpenerExt;

const SCHEME: &str = "nullpointer";
const POLICY: &str = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; \
     object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

/// For the page that runs snippets, and only that one. Same as in server/api.ts.
const SNIPPET_POLICY: &str = "sandbox allow-scripts; default-src 'none'; \
     script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; frame-ancestors 'self'";

fn policy(path: &str) -> &'static str {
    if path == "/sandbox.html" {
        SNIPPET_POLICY
    } else {
        POLICY
    }
}
fn home() -> Url {
    Url::parse("nullpointer://localhost/").expect("a constant address")
}
/// WebView2 cannot use custom schemes directly and shows this one as http.
fn is_ours(url: &Url) -> bool {
    match url.scheme() {
        SCHEME => url.host_str() == Some("localhost"),
        "http" => url.host_str() == Some("nullpointer.localhost") && url.port().is_none(),
        "about" => url.as_str() == "about:blank",
        _ => false,
    }
}
fn open_outside(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "http" | "https") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}
fn open_window(app: &AppHandle, url: Url) -> tauri::Result<()> {
    let number = app.webview_windows().len();
    let label = (number..)
        .map(|n| format!("main-{n}"))
        .find(|l| app.get_webview_window(l).is_none())
        .expect("labels do not run out");
    let (navigate, open) = (app.clone(), app.clone());
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::CustomProtocol(url));
    // Lets the smoke test drive a debug build. Release builds do not have it.
    #[cfg(debug_assertions)]
    let window = match std::env::var("NULLPOINTER_DEBUG_ARGS") {
        Ok(args) => window.additional_browser_args(&args),
        Err(_) => window,
    };
    window
        .title("NullPointer")
        .inner_size(1240.0, 860.0)
        .min_inner_size(380.0, 480.0)
        .on_navigation(move |url| {
            let ours = is_ours(url);
            if !ours {
                open_outside(&navigate, url);
            }
            ours
        })
        // Links that ask for a new tab: another window for our own pages, the
        // normal browser for everything else.
        .on_new_window(move |url, _| {
            if is_ours(&url) {
                let app = open.clone();
                let _ = open.run_on_main_thread(move || {
                    let _ = open_window(&app, url);
                });
            } else {
                open_outside(&open, &url);
            }
            NewWindowResponse::Deny
        })
        .on_download(|_, _| false)
        .build()?;
    Ok(())
}
fn page(status: StatusCode, kind: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, kind)
        .header(header::CONTENT_SECURITY_POLICY, POLICY)
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .body(body)
        .expect("constant headers")
}
fn trouble(reason: &str) -> Response<Vec<u8>> {
    let explanation = if reason == "in-use" {
        "NullPointer is already running with these questions, perhaps as a website \
         that starts with your computer. Close it there, then try again."
            .to_owned()
    } else {
        let safe = reason
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        format!("Your questions are safe. The reason given was: {safe}")
    };
    let html = format!(
        "<!doctype html><html lang=en><meta charset=utf-8><title>NullPointer</title>\
         <style>body{{font:17px/1.6 system-ui,sans-serif;max-width:34em;margin:15vh auto;\
         padding:0 24px;color:#1b2733;background:#f5f7f8}}h1{{color:#162e51;font-family:Georgia,serif}}\
         a{{display:inline-block;padding:9px 18px;border-radius:4px;background:#0b6464;color:#fff;\
         font-weight:650;text-decoration:none}}</style>\
         <h1>NullPointer could not start</h1><p>{explanation}</p><p><a href=\"/try-again\">Try again</a></p>"
    );
    page(
        StatusCode::SERVICE_UNAVAILABLE,
        "text/html; charset=utf-8",
        html.into_bytes(),
    )
}
fn answer(app: &AppHandle, engine: &Arc<Engine>, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = request.uri().path();
    if path.starts_with("/api/") || path.starts_with("/images/") {
        return match engine.ask(&request) {
            Some(Reply {
                status,
                headers,
                body,
            }) => {
                let mut response = Response::builder().status(status);
                for (name, value) in headers {
                    // The body is whole, so these no longer describe it.
                    if !matches!(
                        name.as_str(),
                        "connection" | "transfer-encoding" | "keep-alive"
                    ) {
                        response = response.header(name, value);
                    }
                }
                response
                    .body(body)
                    .unwrap_or_else(|_| page(StatusCode::BAD_GATEWAY, "text/plain", Vec::new()))
            }
            None => page(StatusCode::SERVICE_UNAVAILABLE, "text/plain", Vec::new()),
        };
    }
    if path == "/try-again" {
        engine.restart();
        return page(
            StatusCode::OK,
            "text/html",
            b"<meta http-equiv=refresh content=\"0;url=/\">".to_vec(),
        );
    }
    let assets = app.asset_resolver();
    if let Some(asset) = assets
        .get(path.trim_start_matches('/').to_owned())
        .filter(|_| path != "/")
    {
        let mut response = page(StatusCode::OK, &asset.mime_type, asset.bytes);
        response.headers_mut().insert(
            header::CONTENT_SECURITY_POLICY,
            header::HeaderValue::from_static(policy(path)),
        );
        return response;
    }
    // Every other address is a page of the app, which reads it in the browser.
    if let Err(reason) = engine.wait() {
        return trouble(&reason);
    }
    match assets.get("index.html".to_owned()) {
        Some(asset) => page(StatusCode::OK, "text/html; charset=utf-8", asset.bytes),
        None => trouble("the pages are missing from this build"),
    }
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.webview_windows().values().next() {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol(SCHEME, |context, request, responder| {
            let app = context.app_handle().clone();
            // A model's turn can take minutes, so no request may hold up another.
            std::thread::spawn(move || {
                let engine = app.state::<Arc<Engine>>().inner().clone();
                responder.respond(answer(&app, &engine, request));
            });
        })
        .setup(|app| {
            let engine = Engine::start(
                app.path().resource_dir()?.join("engine"),
                app.package_info().version.to_string(),
            );
            app.manage(engine);
            open_window(app.handle(), home())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("NullPointer could not open a window");
    app.run(|app, event| {
        if let RunEvent::Exit = event {
            app.state::<Arc<Engine>>().stop();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_own_pages_stay_in_the_window() {
        let ours = |s: &str| is_ours(&Url::parse(s).unwrap());
        assert!(ours("nullpointer://localhost/q/1"));
        assert!(ours("http://nullpointer.localhost/help"));
        for other in [
            "https://nullpointer.localhost/",
            "http://nullpointer.localhost:8080/",
            "http://nullpointer.localhost.example.com/",
            "nullpointer://example.com/",
            "http://127.0.0.1/",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,x",
        ] {
            assert!(!ours(other), "{other}");
        }
    }
    #[test]
    fn only_the_snippet_page_may_run_inline_code() {
        assert!(policy("/sandbox.html").starts_with("sandbox allow-scripts;"));
        for path in ["/", "/index.html", "/sandbox.html/", "/q/sandbox.html"] {
            assert!(!policy(path).contains("unsafe-eval"), "{path}");
        }
    }
    #[test]
    fn a_failure_is_shown_as_text() {
        let body = String::from_utf8(trouble("<script>x</script>").into_body()).unwrap();
        assert!(body.contains("&lt;script&gt;"));
        assert!(!body.contains("<script>"));
    }
}
