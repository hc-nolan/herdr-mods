home := env_var_or_default("HERDR_APP_HOME", env_var("HOME") / ".config/herdr-app")

# Symlink mods, layouts and themes into Herdr. Never touches keys.json or settings.json.
install:
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{justfile_directory()}}"
    for src in mods/*/ layouts/*.json themes/*.json; do
        src="${src%/}"
        dest="{{home}}/$src"
        if [[ -e "$dest" && ! -L "$dest" ]]; then
            echo "skip $src: $dest exists and is not a symlink"
            continue
        fi
        mkdir -p "$(dirname "$dest")"
        ln -sfn "$PWD/$src" "$dest"
    done

# Run unit tests and load-check every mod.
check:
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{justfile_directory()}}"
    git ls-files -co --exclude-standard '*.test.mjs' | xargs node --test
    for mod in $(git ls-files -co --exclude-standard '*/mod.json'); do
        herdr-app check "$(dirname "$mod")"
    done
