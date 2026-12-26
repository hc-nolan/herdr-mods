home := env_var_or_default("HERDR_APP_HOME", env_var("HOME") / ".config/herdr-app")

# Symlink the named mods, layouts or themes into Herdr (`all` for the public ones,
# no names to list them). Never touches keys.json or settings.json.
install *names:
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{justfile_directory()}}"
    declare -A items=()
    while IFS= read -r file; do
        case "$file" in
            */mod.json) src="${file%/mod.json}"; name="${src##*/}" ;;
            *) src="$file"; name="$(basename "$file" .json)" ;;
        esac
        items["$name"]="$src"
    done < <(git ls-files '*/mods/*/mod.json' 'layouts/*.json' 'themes/*.json')
    queue=({{names}})
    if (( ${#queue[@]} == 0 )); then
        echo "usage: just install <name>... | all"
        for name in "${!items[@]}"; do kind="${items[$name]#"$name"/}"; printf '  %-14s %s\n' "$name" "${kind%%/*}"; done | sort -b -k2,2 -k1,1
        exit 0
    fi
    # `all` leaves out what only works for the author (a private app behind it).
    if [[ "${queue[*]}" == all ]]; then
        queue=()
        for name in "${!items[@]}"; do
            [[ " hyperfix-tasks main-tasks " == *" $name "* ]] || queue+=("$name")
        done
    fi
    for name in "${queue[@]}"; do
        [[ -n "${items[$name]:-}" ]] || { echo "unknown name: $name" >&2; exit 1; }
    done
    # A layout brings the mods from this repo that it places.
    for name in "${queue[@]}"; do
        [[ "${items[$name]}" == layouts/* ]] || continue
        for mod in $(grep -oE '"mod": *"[^"]+"' "${items[$name]}" | cut -d'"' -f4 | sort -u); do
            [[ -n "${items[$mod]:-}" ]] && queue+=("$mod")
        done
    done
    for name in $(printf '%s\n' "${queue[@]}" | sort -u); do
        src="${items[$name]}"
        dest="{{home}}/${src#"$name"/}"  # <name>/mods/<name> installs as mods/<name>
        if [[ -e "$dest" && ! -L "$dest" ]]; then
            echo "skip $src: $dest exists and is not a symlink"
            continue
        fi
        mkdir -p "$(dirname "$dest")"
        ln -sfn "$PWD/$src" "$dest"
        echo "installed $src"
    done

# Run unit tests and load-check every mod.
check:
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{justfile_directory()}}"
    git ls-files -co --exclude-standard '*.test.mjs' | xargs node --test
    git ls-files -co --exclude-standard '*_test.py' | xargs uvx pytest -q -p no:cacheprovider
    for mod in $(git ls-files -co --exclude-standard '*/mod.json'); do
        herdr-app check "$(dirname "$mod")"
    done
