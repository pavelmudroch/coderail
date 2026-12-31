unalias cr 2>/dev/null || true

_cr() {
    deno run -A "$CODERAIL_ROOT/tools/cr/main.ts" "$@"
}

cr() {
    case "${1-}" in
        use)
            _cr_output=$(_cr "$@" --shell) || return $?
            set -- "$_cr_output"
            unset _cr_output
            eval "$1"
            ;;
        *)
            _cr "$@"
            ;;
    esac
}