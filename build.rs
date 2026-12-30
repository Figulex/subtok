//! Puts the icon and version into the Windows program. Works with windres (MinGW) or rc.exe (Visual Studio).
use std::{env, path::PathBuf, process::Command};

fn main() {
    println!("cargo:rerun-if-changed=ui");
    println!("cargo:rerun-if-changed=res");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let msvc = env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join(if msvc { "app.res" } else { "app.o" });
    let made = if msvc {
        Command::new("rc.exe").current_dir("res").arg("/nologo").arg(format!("/fo{}", out.display())).arg("app.rc").status()
    } else {
        Command::new("x86_64-w64-mingw32-windres").current_dir("res").arg("app.rc").arg("-o").arg(&out).status()
    };
    match made {
        Ok(s) if s.success() => println!("cargo:rustc-link-arg-bins={}", out.display()),
        _ => println!("cargo:warning=The icon could not be added, because {} was not found.", if msvc { "rc.exe" } else { "windres" }),
    }
}
