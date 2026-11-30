use sha2::{Digest, Sha256};
use std::{fs, io, path::Path};

pub const ASSETS: [&str; 6] = [
    "avdeyev-tui-aarch64-apple-darwin",
    "avdeyev-tui-x86_64-apple-darwin",
    "avdeyev-tui-aarch64-unknown-linux-musl",
    "avdeyev-tui-x86_64-unknown-linux-musl",
    "avdeyev_tui.js",
    "avdeyev_tui_bg.wasm",
];

fn manifest(release: &Path, tag: &str) -> io::Result<String> {
    let commit = tag.strip_prefix("build-").unwrap_or("");
    if commit.len() != 40
        || !commit
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
    {
        return Err(io::Error::other(
            "Expected build-<40 lowercase hex commit SHA>",
        ));
    }
    let mut checksums = format!("release {tag}\n");
    for name in ASSETS {
        let bytes = fs::read(release.join(name))?;
        if bytes.is_empty() {
            return Err(io::Error::other(format!("Empty release asset: {name}")));
        }
        checksums.push_str(&format!("{:x}  {name}\n", Sha256::digest(bytes)));
    }
    Ok(checksums)
}

pub fn package(release: &Path, site: &Path, tag: &str) -> io::Result<()> {
    let html = fs::read_to_string(site.join("index.html"))?;
    if !html.contains("const development = false;") {
        return Err(io::Error::other(
            "Production packaging requires cargo xtask wasm --production",
        ));
    }
    // Validate every artifact before replacing the current trust manifest.
    let checksums = manifest(release, tag)?;
    fs::write(site.join("checksums.txt"), checksums)?;
    fs::write(
        site.join("install.sh"),
        include_str!("../../public/install.sh"),
    )?;
    // Executable assets belong in GitHub Releases, never in deployed static assets.
    let wasm = site.join("wasm");
    if wasm.exists() {
        fs::remove_dir_all(wasm)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_all_assets_and_replaces_only_the_current_manifest() {
        let root = std::env::temp_dir().join(format!("portfolio-release-{}", std::process::id()));
        let release = root.join("release");
        let site = root.join("site");
        fs::create_dir_all(&release).unwrap();
        fs::create_dir_all(site.join("wasm")).unwrap();
        fs::write(site.join("index.html"), "const development = false;").unwrap();
        let tag = format!("build-{}", "a".repeat(40));
        assert!(package(&release, &site, &tag).is_err());
        assert!(!site.join("checksums.txt").exists());
        for name in ASSETS {
            fs::write(release.join(name), name.as_bytes()).unwrap();
        }
        package(&release, &site, &tag).unwrap();
        let checksums = fs::read_to_string(site.join("checksums.txt")).unwrap();
        assert!(checksums.starts_with(&format!("release {tag}\n")));
        assert_eq!(checksums.lines().count(), 7);
        for name in ASSETS {
            assert!(checksums.contains(&format!("{:x}  {name}\n", Sha256::digest(name.as_bytes()))));
        }
        assert!(!site.join("wasm").exists());
        assert_eq!(
            fs::read_to_string(site.join("install.sh")).unwrap(),
            include_str!("../../public/install.sh")
        );
        let next = format!("build-{}", "b".repeat(40));
        package(&release, &site, &next).unwrap();
        assert!(fs::read_to_string(site.join("checksums.txt"))
            .unwrap()
            .starts_with(&format!("release {next}\n")));
        assert_eq!(fs::read_dir(&site).unwrap().count(), 3);
        assert!(manifest(&release, "build-';exit 0").is_err());
        assert!(manifest(&release, &format!("build-{}", "A".repeat(40))).is_err());
        fs::write(site.join("index.html"), "const development = true;").unwrap();
        assert!(package(&release, &site, &tag).is_err());
        fs::write(release.join(ASSETS[0]), []).unwrap();
        assert!(manifest(&release, &tag).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
