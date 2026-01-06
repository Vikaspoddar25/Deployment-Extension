#!/bin/bash
# Create solid blue placeholder icons

cd "$(dirname "$0")/icons"

# Create solid blue PNG files using ImageMagick or sips
for size in 16 48 128; do
    # Try ImageMagick first
    if command -v convert &> /dev/null; then
        convert -size ${size}x${size} xc:'#0176d3' "icon${size}.png"
        echo "Created icon${size}.png using ImageMagick"
    # Fallback to sips (macOS) - create from a solid color
    elif command -v sips &> /dev/null; then
        # Create a temporary 1x1 blue image first
        python3 << PYEOF
from base64 import b64decode
import struct

# Minimal valid PNG for 1x1 blue pixel
png_data = b64decode('''
iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==
''')
with open('temp_blue.png', 'wb') as f:
    f.write(png_data)
PYEOF
        
        if [ -f temp_blue.png ]; then
            sips -z $size $size temp_blue.png --out "icon${size}.png" &> /dev/null
            rm -f temp_blue.png
            echo "Created icon${size}.png using sips"
        else
            echo "Could not create icon${size}.png"
        fi
    else
        echo "No image tool available for icon${size}.png"
    fi
done

echo "Done!"

