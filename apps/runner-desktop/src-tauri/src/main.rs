//! Desktop binary entry. Enable `--features desktop` to compile the Tauri shell.

fn main() {
    #[cfg(feature = "desktop")]
    {
        tauri::Builder::default()
            .invoke_handler(tauri::generate_handler![
                multiplayer_runner_desktop::pair,
                multiplayer_runner_desktop::status,
                multiplayer_runner_desktop::pause,
                multiplayer_runner_desktop::resume,
                multiplayer_runner_desktop::kill,
                multiplayer_runner_desktop::run_simulate,
            ])
            .run(tauri::generate_context!())
            .expect("error while running MULTIPLAYER runner desktop");
        return;
    }

    #[cfg(not(feature = "desktop"))]
    {
        eprintln!(
            "multiplayer-runner-desktop was built without the `desktop` feature.\n\
             Use the `multiplayer-runner` CLI, or rebuild with --features desktop."
        );
        std::process::exit(2);
    }
}
