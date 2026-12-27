if [[ -f "$HOME/.bashrc" && ! "$HOME/.bashrc" -ef "${BASH_SOURCE[0]}" ]]; then
    source "$HOME/.bashrc"
fi

source "$(dirname -- "${BASH_SOURCE[0]}")/bash-env" || return 1
