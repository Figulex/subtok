//! Starts the helper that runs the voice and timing models.
use anyhow::{anyhow, Result};
use ort::{environment::Environment, session::Session};
use std::{path::Path, sync::OnceLock};

static READY: OnceLock<std::result::Result<Environment, String>> = OnceLock::new();

pub fn init(lib: &Path) -> Result<&'static Environment> {
    READY
        .get_or_init(|| ort::init_from(lib).map_err(|e| e.to_string())?.build().map_err(|e| e.to_string()))
        .as_ref()
        .map_err(|e| anyhow!("The voice helper could not start: {e}"))
}

pub fn session(model: &Path, gpu: bool) -> Result<Session> {
    let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    let e = |e: ort::Error<ort::session::builder::SessionBuilder>| anyhow!("{e}");
    let env = READY.get().and_then(|r| r.as_ref().ok()).ok_or_else(|| anyhow!("The voice helper is not running."))?;
    let mut b = Session::builder(env)?.with_intra_threads((cores / 2).clamp(2, 12)).map_err(e)?;
    if gpu {
        b = b.with_parallel_execution(false).map_err(e)?.with_memory_pattern(false).map_err(e)?;
        b = b.with_execution_providers([ort::ep::DirectML::default().build().error_on_failure()]).map_err(e)?;
    }
    Ok(b.commit_from_file(model)?)
}
