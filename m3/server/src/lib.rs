pub mod board;
pub mod publication;
use http_body_util::Full;
use hyper::{Response, body::Bytes};
use serde_json::{Value, json};

pub type Reply = Response<Full<Bytes>>;
pub fn reply(code: u16, mime: &str, data: impl Into<Bytes>) -> Reply {
    const CSP: &str = concat!(
        "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; ",
        "form-action 'self'; object-src 'none'"
    );
    Response::builder()
        .status(code)
        .header("content-type", mime)
        .header("cache-control", "private, no-store")
        .header("x-campaignrepo-read-only", "1")
        .header("x-content-type-options", "nosniff")
        .header("referrer-policy", "no-referrer")
        .header("content-security-policy", CSP)
        .body(Full::new(data.into()))
        .unwrap()
}
pub fn json_response(status: u16, value: Value) -> Reply {
    reply(status, "application/json", value.to_string())
}
pub fn deny(code: u16) -> Reply {
    json_response(
        code,
        json!({"error":match code{404=>"Not found",503=>"Content unavailable",_=>"Request denied"}}),
    )
}
