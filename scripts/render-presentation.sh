#!/usr/bin/env bash
# Render a Marp presentation that contains Mermaid diagrams.
# It pre-renders Mermaid blocks to SVG images and then runs marp-cli.
#
# Usage: ./scripts/render-presentation.sh docs/my-presentation.md [marp-cli-options]
# Example: ./scripts/render-presentation.sh docs/target-repository-presentation.md --pdf

set -e

SOURCE_MD="$1"
shift

if [ -z "$SOURCE_MD" ]; then
  echo "Usage: $0 <markdown-file> [marp-cli-options]"
  exit 1
fi

# 1. Pre-render mermaid diagrams and generate a temporary MD file
node "$(dirname "$0")/marp-mermaid.mjs" "$SOURCE_MD"

TEMP_MD="${SOURCE_MD%.md}.marp.md"
if [ ! -f "$TEMP_MD" ]; then
  echo "No mermaid pre-processing needed, using source file directly."
  TEMP_MD="$SOURCE_MD"
fi

OUTPUT_FILE="${SOURCE_MD%.md}.html"

# If --pdf is passed, change output extension
for arg in "$@"; do
  if [ "$arg" == "--pdf" ]; then
    OUTPUT_FILE="${SOURCE_MD%.md}.pdf"
  fi
done

# 2. Run Marp CLI on the temporary file
echo "Running Marp..."
npx -y @marp-team/marp-cli --no-stdin "$TEMP_MD" --allow-local-files --html "$@" -o "$OUTPUT_FILE"

# 3. Cleanup temporary file
if [ "$TEMP_MD" != "$SOURCE_MD" ]; then
  rm "$TEMP_MD"
fi

echo "Done! Rendered to $OUTPUT_FILE"
