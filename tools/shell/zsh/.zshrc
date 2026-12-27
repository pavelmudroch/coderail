# macOS sets HISTFILE in /etc/zshrc before loading this file.
if [[ -n ${ZDOTDIR-} && ${HISTFILE-} == "$ZDOTDIR/.zsh_history" ]]; then
    HISTFILE="$HOME/.zsh_history"
fi

if [[ -f "$HOME/.zshrc" && ! "$HOME/.zshrc" -ef "${(%):-%x}" ]]; then
    typeset _coderail_zdotdir="${ZDOTDIR-}"
    {
        unset ZDOTDIR
        source "$HOME/.zshrc"
    } always {
        if [[ -n $_coderail_zdotdir ]]; then
            export ZDOTDIR="$_coderail_zdotdir"
        fi
        unset _coderail_zdotdir
    }
fi

source "${${(%):-%x}:A:h}/.zshenv" || return 1
