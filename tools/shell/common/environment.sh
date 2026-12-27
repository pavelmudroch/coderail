export CODERAIL_ROOT

case ":$PATH:" in
    *":$CODERAIL_ROOT/tools/bin:"*) ;;
    *) export PATH="$CODERAIL_ROOT/tools/bin:$PATH" ;;
esac

source "$CODERAIL_ROOT/tools/shell/common/functions.sh"
