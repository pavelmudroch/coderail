[Wiki home](../README.md) / [Internals](README.md) / Environment and command discovery

# Environment and command discovery

The VS Code workspace configures a default CodeRail terminal profile for macOS and Linux. It sets `BASH_ENV` and `ZDOTDIR` to the workbench's shell initialization files; the Linux profile starts Bash with the workbench's rc file, and the macOS profile starts Zsh.

The shell initialization exports `CODERAIL_ROOT`, prepends `tools/bin` to `PATH` if absent, and loads the shared shell functions. The current `cr` function only prints the path to its definition. It does not implement CLI commands.
