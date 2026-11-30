/// Shared by the WASM header and static HTML generator.
pub fn terminal_command(origin: &str, development: bool) -> String {
    let origin = origin.trim_end_matches('/');
    let local_http = origin.strip_prefix("http://").is_some_and(|authority| {
        ["localhost", "127.0.0.1", "[::1]"].iter().any(|host| {
            authority == *host
                || authority
                    .strip_prefix(&format!("{host}:"))
                    .is_some_and(|port| {
                        !port.is_empty()
                            && port.bytes().all(|b| b.is_ascii_digit())
                            && port.parse::<u16>().is_ok()
                    })
        })
    });
    let origin = if origin.starts_with("https://") || (development && local_http) {
        origin.to_owned()
    } else if let Some(authority) = origin.strip_prefix("http://") {
        format!("https://{authority}")
    } else {
        "https://avdeyev.dev".to_owned()
    };
    // An explicit scheme, no redirects and no curlrc keep the command short.
    format!("curl -qfsS {origin} | sh")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn http_is_allowed_only_for_explicit_loopback_origins() {
        for origin in [
            "http://localhost",
            "http://127.0.0.1:5176",
            "http://[::1]:5176/",
        ] {
            assert!(terminal_command(origin, true).contains("curl -qfsS http://"));
            assert!(terminal_command(origin, false).contains("curl -qfsS https://"));
        }
        for origin in [
            "https://avdeyev.dev",
            "http://avdeyev.dev",
            "https://localhost",
            "http://localhost.evil.example",
            "http://127.0.0.1@evil.example",
            "http://localhost:bad",
            "http://localhost:5176/path",
        ] {
            assert!(terminal_command(origin, true).contains("curl -qfsS https://"));
        }
    }
}
