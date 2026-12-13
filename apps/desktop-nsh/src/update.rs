//! Explicit installation into a new version directory. The running binary
//! and its profile are never written by the updater.

use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};

use nsh_updater::{Available, Config, Download, install::Installation};

pub const DOWNLOADS: &str = "https://118.89.182.235/downloads/windows";
const ID: &str = "org.moontvplus.desktop-nsh.appearance-trial";
const MAX_ASSET: u64 = 512 * 1024 * 1024;
const PUBLIC_KEY: &str = include_str!("../keys/windows-update-public.txt");

pub fn configured() -> bool {
    crate::visual_preview::official() && !PUBLIC_KEY.trim().is_empty()
}

fn config(public_key: &str, current: &str) -> Result<Config, String> {
    Config::parse(
        serde_json::json!({
            "id": ID, "version": current, "publicKey": public_key,
            "url": format!("{DOWNLOADS}/latest.json")
        })
        .to_string()
        .as_bytes(),
    )
    .map_err(|e| e.to_string())
}

const GITHUB_FEED: &str = "https://github.com/NingKingStar/nTV/releases/latest/download";
const MANIFEST_LIMIT: u64 = 64 * 1024;
const SIGNATURE_LIMIT: u64 = 256;

fn response(url: &str, timeout: Duration) -> Result<ureq::Response, String> {
    if !url.starts_with("https://") || timeout.is_zero() {
        return Err("更新地址不合法或请求已超时".into());
    }
    // Keep the instance's proxy policy, but never forward login headers.
    let response = crate::api_transport::proxy_agent_builder(url)
        .https_only(true)
        .timeout_connect(timeout.min(Duration::from_secs(6)))
        .timeout(timeout)
        .redirects(4)
        .build()
        .get(url)
        .set("Cache-Control", "no-cache")
        .set("Accept-Encoding", "identity")
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(status, _) => format!("HTTP {status}"),
            _ => "连接失败或超时".to_owned(),
        })?;
    if response.status() != 200 || !response.get_url().starts_with("https://") {
        return Err("更新服务器返回了非预期响应".into());
    }
    Ok(response)
}

fn small(url: &str, max: u64, deadline: std::time::Instant) -> Result<Vec<u8>, String> {
    let left = deadline.saturating_duration_since(std::time::Instant::now());
    let mut bytes = Vec::new();
    response(url, left.min(Duration::from_secs(10)))?
        .into_reader()
        .take(max + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "读取更新信息失败")?;
    if bytes.is_empty() || bytes.len() as u64 > max {
        return Err("更新清单或签名大小异常".into());
    }
    Ok(bytes)
}

pub fn check() -> Result<Option<Available>, String> {
    if !configured() {
        return Err("当前构建未配置正式更新签名公钥".into());
    }
    let config = config(PUBLIC_KEY.trim(), env!("CARGO_PKG_VERSION"))?;
    check_feeds(&config, |base, deadline| {
        Ok((
            small(&format!("{base}/latest.json"), MANIFEST_LIMIT, deadline)?,
            small(
                &format!("{base}/latest.json.sig"),
                SIGNATURE_LIMIT,
                deadline,
            )?,
        ))
    })
}

fn check_feeds(
    config: &Config,
    mut fetch: impl FnMut(&str, std::time::Instant) -> Result<(Vec<u8>, Vec<u8>), String>,
) -> Result<Option<Available>, String> {
    let mut errors = Vec::new();
    let mut current = false;
    for (name, base) in [("腾讯云", DOWNLOADS), ("GitHub", GITHUB_FEED)] {
        // A retry always fetches a complete pair from one origin, under one deadline.
        let deadline = std::time::Instant::now() + Duration::from_secs(18);
        match check_pair(config, || fetch(base, deadline)) {
            Ok(Some(asset)) => return Ok(Some(asset)),
            // The primary may still be serving an older, correctly signed manifest.
            Ok(None) => current = true,
            Err(error) => errors.push(format!("{name}：{error}")),
        }
    }
    if current {
        Ok(None)
    } else {
        Err(errors.join("，"))
    }
}

fn check_pair(
    config: &Config,
    mut fetch: impl FnMut() -> Result<(Vec<u8>, Vec<u8>), String>,
) -> Result<Option<Available>, String> {
    let public = config.public_key.as_deref().ok_or("缺少更新签名公钥")?;
    let (manifest, signature) = fetch()?;
    if nsh_updater::verify(public, &manifest, &signature).is_ok() {
        return validate(config, &manifest, &signature);
    }
    let (manifest, signature) = fetch()?;
    validate(config, &manifest, &signature)
}

fn github_package(version: &str) -> String {
    format!(
        "https://github.com/NingKingStar/MoonTVPlus/releases/download/windows-nsh-v{version}/MoonTVPlus-{version}-Windows-x64-portable.zip"
    )
}

fn validate(config: &Config, bytes: &[u8], signature: &[u8]) -> Result<Option<Available>, String> {
    let result = config
        .check(bytes, Some(signature), "windows-x86_64")
        .map_err(|_| "清单签名、应用标识或格式无效")?;
    // NSH also returns None for a missing platform. Don't mask a broken feed
    // as an up-to-date client. Only inspect data authenticated by check().
    let signed: nsh_updater::Manifest =
        serde_json::from_slice(bytes).map_err(|_| "更新清单格式无效")?;
    let asset = signed
        .platforms
        .get("windows-x86_64")
        .ok_or("缺少 Windows x64 安装包")?;
    let version = &signed.version;
    if version.split('.').count() != 3
        || !version
            .split('.')
            .all(|field| !field.is_empty() && field.bytes().all(|c| c.is_ascii_digit()))
        || asset.url != github_package(version)
        || asset.size.is_none_or(|n| n == 0 || n > MAX_ASSET)
        || asset
            .sha256
            .as_ref()
            .is_none_or(|h| h.len() != 64 || !h.bytes().all(|c| c.is_ascii_hexdigit()))
    {
        return Err("更新资产不属于正式 Windows 发行".into());
    }
    Ok(result)
}

struct Scratch(PathBuf);
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[derive(Debug)]
enum InstallFailure {
    // Only the input stream or its integrity can benefit from a second source.
    Transfer(String),
    Local(String),
}

impl From<std::io::Error> for InstallFailure {
    fn from(error: std::io::Error) -> Self {
        Self::Local(format!("无法写入更新目录：{error}"))
    }
}

fn ensure_new(target: &Path) -> Result<(), InstallFailure> {
    match fs::symlink_metadata(target) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
        Ok(_) => Err(InstallFailure::Local(
            "目标版本目录已存在，未覆盖任何文件".into(),
        )),
    }
}

fn publish_new(staging: &Path, target: &Path) -> Result<(), InstallFailure> {
    use std::os::windows::ffi::OsStrExt;
    use windows::{Win32::Storage::FileSystem::MoveFileW, core::PCWSTR};
    let wide = |p: &Path| {
        p.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>()
    };
    let from = wide(staging);
    let to = wide(target);
    // SAFETY: both buffers are live and NUL-terminated. MoveFileW cannot
    // replace a directory created concurrently after the initial check.
    unsafe { MoveFileW(PCWSTR(from.as_ptr()), PCWSTR(to.as_ptr())) }
        .map_err(|_| InstallFailure::Local("无法创建新版目录，请检查权限或同名目录".into()))
}

fn install_into(
    root: &Path,
    asset: Available,
    mut reader: impl Read,
) -> Result<PathBuf, InstallFailure> {
    let target = root.join(format!("MoonTVPlus-{}", asset.version));
    ensure_new(&target)?;
    fs::create_dir_all(root)?;
    let scratch = root.join(format!(
        ".pending-{}-{}",
        std::process::id(),
        crate::api_transport::now_ms()
    ));
    fs::create_dir(&scratch)?;
    let scratch = Scratch(scratch);
    let archive = scratch.0.join("release.zip");
    let mut out = fs::File::create_new(&archive)?;
    let hash = asset
        .sha256
        .as_deref()
        .ok_or_else(|| InstallFailure::Local("缺少 SHA256".into()))?;
    let mut verify = Download::new(hash, asset.size);
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|_| InstallFailure::Transfer("下载中断".into()))?;
        if n == 0 {
            break;
        }
        verify
            .update(&buf[..n])
            .map_err(|_| InstallFailure::Transfer("文件超出签名大小".into()))?;
        out.write_all(&buf[..n])?;
    }
    verify
        .finish()
        .map_err(|_| InstallFailure::Transfer("文件长度或 SHA256 校验失败".into()))?;
    out.sync_all()?;
    drop(out);
    let staging = scratch.0.join("prepared");
    fs::create_dir(&staging)?;
    let executable = staging.join("moontvplus.exe");
    let installation = Installation::directory(&staging, &executable)
        .ok_or_else(|| InstallFailure::Local("无效的安装位置".into()))?;
    installation
        .install(&archive)
        .map_err(|_| InstallFailure::Local("解压失败，请检查可用空间和版本包结构".into()))?;
    if !executable.is_file() || !staging.join("runtime").is_dir() {
        return Err(InstallFailure::Local("更新包缺少运行时或主程序".into()));
    }
    publish_new(&staging, &target)?;
    Ok(target)
}

fn install_from<R: Read>(
    root: &Path,
    asset: &Available,
    mut fetch: impl FnMut(&str) -> Result<R, String>,
) -> Result<PathBuf, String> {
    // The signed URL remains the official GitHub asset for old clients.
    // The first route can only supply identical bytes for this signed version.
    let mirror = format!(
        "{DOWNLOADS}/packages/MoonTVPlus-{}-Windows-x64-portable.zip",
        asset.version
    );
    let target = root.join(format!("MoonTVPlus-{}", asset.version));
    let mut errors = Vec::new();
    for (name, url) in [("腾讯云", mirror.as_str()), ("GitHub", asset.url.as_str())] {
        let attempt = ensure_new(&target)
            .and_then(|()| fetch(url).map_err(InstallFailure::Transfer))
            .and_then(|reader| install_into(root, asset.clone(), reader));
        match attempt {
            Ok(path) => return Ok(path),
            Err(InstallFailure::Local(message)) => return Err(message),
            Err(InstallFailure::Transfer(message)) => errors.push(format!("{name}：{message}")),
        }
    }
    Err(errors.join("，"))
}

fn same_release(expected: &Available, actual: &Available) -> bool {
    expected.version == actual.version
        && expected.url == actual.url
        && expected.sha256 == actual.sha256
        && expected.size == actual.size
}

pub fn install(expected: &Available) -> Result<PathBuf, String> {
    let asset = check()?
        .filter(|asset| same_release(expected, asset))
        .ok_or("更新清单已变更，请重新检查")?;
    let root = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .ok_or("无法找到本机应用目录")?
        .join("MoonTVPlus")
        .join("versions");
    install_from(&root, &asset, |url| {
        response(url, Duration::from_secs(180)).map(|r| r.into_reader())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signed_release_installation_keeps_existing_data() {
        let Some(fixtures) = std::env::var_os("MOONTV_UPDATE_TEST_FIXTURES") else {
            return;
        };
        let fixtures = PathBuf::from(fixtures);
        let key = fs::read_to_string(fixtures.join("public.txt")).unwrap();
        let bytes = fs::read(fixtures.join("latest.json")).unwrap();
        let signature = fs::read(fixtures.join("latest.json.sig")).unwrap();
        let config = super::config(key.trim(), "1.0.5").unwrap();
        let asset = validate(&config, &bytes, &signature).unwrap().unwrap();
        assert_eq!(asset.version, "1.0.6");
        assert!(
            validate(
                &super::config(key.trim(), "1.0.6").unwrap(),
                &bytes,
                &signature
            )
            .unwrap()
            .is_none()
        );
        assert!(validate(&config, &bytes, b"invalid signature").is_err());
        let wrong_key =
            super::config("11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=", "1.0.5").unwrap();
        assert!(validate(&wrong_key, &bytes, &signature).is_err());
        let mut tampered = bytes.clone();
        tampered.push(b' ');
        assert!(validate(&config, &tampered, &signature).is_err());
        let mut attempts = 0;
        let recovered = check_pair(&config, || {
            attempts += 1;
            let manifest = if attempts == 1 { &tampered } else { &bytes };
            Ok((manifest.clone(), signature.clone()))
        })
        .unwrap()
        .unwrap();
        assert_eq!(recovered.version, asset.version);
        assert_eq!(attempts, 2);
        let mut attempts = 0;
        let rejected = check_pair(&config, || {
            attempts += 1;
            Ok((tampered.clone(), signature.clone()))
        });
        assert!(rejected.is_err());
        assert_eq!(attempts, 2);
        let root = fixtures.join(format!("installed-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let _cleanup = Scratch(root.clone());
        let old = root.join("MoonTVPlus-1.0.5");
        fs::create_dir(&old).unwrap();
        fs::write(old.join("moontvplus.exe"), b"previous executable").unwrap();
        fs::write(root.join("profile-sentinel"), b"old data").unwrap();
        let archive = fs::read(fixtures.join("MoonTVPlus-1.0.6-Windows-x64-portable.zip")).unwrap();
        assert!(install_into(&root, asset.clone(), &archive[..archive.len() - 1]).is_err());
        let mut invalid = archive.clone();
        invalid[0] ^= 1;
        assert!(install_into(&root, asset.clone(), invalid.as_slice()).is_err());
        // A release can be well signed but packaged incorrectly.
        let bad_package = b"not a portable archive";
        let mut wrong_layout = asset.clone();
        use sha2::Digest;
        wrong_layout.sha256 = Some(format!("{:x}", sha2::Sha256::digest(bad_package)));
        wrong_layout.size = Some(bad_package.len() as u64);
        assert!(install_into(&root, wrong_layout, &bad_package[..]).is_err());
        assert!(!root.join("MoonTVPlus-1.0.6").exists());
        let installed = install_into(&root, asset.clone(), archive.as_slice()).unwrap();
        assert!(installed.join("runtime").join("sentinel.txt").is_file());
        assert!(install_into(&root, asset, archive.as_slice()).is_err());
        assert_eq!(
            fs::read(old.join("moontvplus.exe")).unwrap(),
            b"previous executable"
        );
        assert_eq!(
            fs::read(root.join("profile-sentinel")).unwrap(),
            b"old data"
        );
        assert_eq!(fs::read_dir(&root).unwrap().count(), 3);
    }

    fn isolated(label: &str) -> Scratch {
        let path = std::env::temp_dir().join(format!(
            "ntv-updater-{label}-{}-{}",
            std::process::id(),
            crate::api_transport::now_ms()
        ));
        fs::create_dir(&path).unwrap();
        Scratch(path)
    }

    fn fixture_asset(bytes: &[u8]) -> Available {
        use sha2::Digest;
        let mut a = Available::default();
        a.version = "1.0.9".to_owned();
        a.url = github_package(&a.version);
        a.sha256 = Some(format!("{:x}", sha2::Sha256::digest(bytes)));
        a.size = Some(bytes.len() as u64);
        a
    }

    #[test]
    fn dual_download_is_bounded_and_does_not_reuse_bad_bytes() {
        let root = isolated("transfer");
        let asset = fixture_asset(b"abc");
        let mut requests = vec![];
        let error = install_from(&root.0, &asset, |url| {
            requests.push(url.to_string());
            Ok(if requests.len() == 1 {
                &b"a"[..]
            } else {
                &b"bad"[..]
            })
        })
        .unwrap_err();
        assert_eq!(
            requests,
            [
                format!("{DOWNLOADS}/packages/MoonTVPlus-1.0.9-Windows-x64-portable.zip"),
                asset.url
            ]
        );
        assert!(error.contains("腾讯云") && error.contains("GitHub"));
        assert_eq!(fs::read_dir(&root.0).unwrap().count(), 0);
    }

    #[test]
    fn verified_but_broken_package_and_existing_target_stop_immediately() {
        let root = isolated("local");
        let asset = fixture_asset(b"not a zip");
        let mut calls = 0;
        let mut fetch = |_: &str| {
            calls += 1;
            Ok(&b"not a zip"[..])
        };
        assert!(install_from(&root.0, &asset, &mut fetch).is_err());
        let target = root.0.join("MoonTVPlus-1.0.9");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("sentinel"), b"old").unwrap();
        assert!(install_from(&root.0, &asset, &mut fetch).is_err());
        assert_eq!(calls, 1);
        assert_eq!(fs::read(target.join("sentinel")).unwrap(), b"old");
    }

    #[test]
    fn no_clobber_even_when_target_appears_during_download() {
        let root = isolated("race");
        let staged = root.0.join("stage");
        let dest = root.0.join("dest");
        fs::create_dir(&staged).unwrap();
        ensure_new(&dest).unwrap();
        fs::create_dir(&dest).unwrap();
        assert!(publish_new(&staged, &dest).is_err());
        assert!(dest.is_dir() && staged.is_dir());
    }

    #[test]
    fn signed_offer_is_bound_to_the_selected_bytes() {
        let asset = fixture_asset(b"abc");
        assert!(same_release(&asset, &asset));
        assert!(!same_release(&asset, &fixture_asset(b"xyz")));
        let mut other = asset.clone();
        other.size = Some(4);
        assert!(!same_release(&asset, &other));
        other = asset.clone();
        other.url.push_str("?replaced");
        assert!(!same_release(&asset, &other));
    }

    #[test]
    fn each_feed_retries_a_mismatched_signature_only_once() {
        let c = config(PUBLIC_KEY.trim(), "1.0.6").unwrap();
        let mut requests = vec![];
        assert!(
            check_feeds(&c, |base, _| {
                requests.push(base.to_owned());
                Ok((b"{}".to_vec(), b"invalid".to_vec()))
            })
            .is_err()
        );
        assert_eq!(requests, [DOWNLOADS, DOWNLOADS, GITHUB_FEED, GITHUB_FEED]);
    }
}
