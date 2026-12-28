//! 发布前后使用桌面更新器的公钥和配置版本验证所有平台的更新包。
use base64::{engine::general_purpose::STANDARD, Engine as _};
use minisign_verify::{PublicKey, Signature};
use std::{env, fs};
type Check<T> = Result<T, Box<dyn std::error::Error>>;

fn decode(text: &str) -> Check<String> {
    Ok(String::from_utf8(STANDARD.decode(text.trim())?)?)
}

fn verify(installer: &[u8], signature: &str, key: &str, version: &str) -> Check<()> {
    let public_key = PublicKey::decode(&decode(key)?)?;
    let signature = Signature::decode(&decode(signature)?)?;
    public_key.verify(installer, &signature, true)?;
    // Tauri CLI 把应用版本放在签名覆盖的可信注释中。只在验签通过后读取。
    let mut versions = signature
        .trusted_comment()
        .split('\t')
        .filter_map(|value| value.strip_prefix("version:"));
    if versions.next() != Some(version) || versions.next().is_some() {
        return Err("Missing or mismatched signed app version".into());
    }
    Ok(())
}

fn main() -> Check<()> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let (pairs, remainder) = args.as_chunks::<2>();
    if pairs.is_empty() || !remainder.is_empty() {
        return Err("expected installer and signature pairs".into());
    }
    let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json"))?;
    let key = config["plugins"]["updater"]["pubkey"]
        .as_str()
        .ok_or("missing updater public key")?;
    let version = config["version"].as_str().ok_or("missing version")?;
    for [file, signature_file] in pairs {
        let installer = fs::read(file)?;
        let signature = fs::read_to_string(signature_file)?;
        verify(&installer, &signature, key, version)?;
        println!("Verified {file:?} and signed version {version}.");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    // 仅为测试样本签名的临时 Tauri signer 密钥对。这里只保留公钥和签名。
    const PUBLIC: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IEFGQjI4NzZDM0FBMjczNUMKUldSY2M2STZiSWV5cjRMREZUL3FiVGRMc0pPb0NCNnFJeUdTUzl4SEhpZVNXcGNjWlBqbWdtZ1MK";
    const SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSY2M2STZiSWV5cjBMMWhpemdOcW5VNXNPd3NYRGpVYWxRSU5wWE9GSnFKaVdtVlEvc2k1Q0VQWHVHNjZjeEFmaFBSZmszWEtmTHZKUmREYnVYaUVSK1YrWitBaklPOEEwPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MTMwNTUzCWZpbGU6dmVyaWZpY2F0aW9uLWZpeHR1cmUudHh0CXZlcnNpb246MS4yLjMKb0pQdUlDd0JsSE5CUW5XUkt2N01GenR5ZHNFcTJKL2VicVRtMThuSXhtb21wcjNISm00ZllMNjNScXVWd3RCTUVvTlkrVUplMGtaelJNZVlEWlJWRFE9PQo=";
    const BYTES: &[u8] = b"whoosh update verification sample";

    #[test]
    fn verifies_cli_signature_and_version() {
        verify(BYTES, SIGNATURE, PUBLIC, "1.2.3").unwrap();
        assert!(verify(b"different bytes", SIGNATURE, PUBLIC, "1.2.3").is_err());
        assert!(verify(BYTES, SIGNATURE, PUBLIC, "1.2.4").is_err());
    }

    #[test]
    fn configured_updater_only_accepts_its_own_signatures() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater = &config["plugins"]["updater"];
        assert_eq!(updater["requireSignedVersion"], true);
        let public = updater["pubkey"].as_str().unwrap();
        PublicKey::decode(&decode(public).unwrap()).unwrap();
        assert!(verify(BYTES, SIGNATURE, public, "1.2.3").is_err());
    }
}
