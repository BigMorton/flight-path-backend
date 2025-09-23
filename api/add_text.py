# Vercel Serverless Function (Python) - Text Overlay Service
# FINAL VERSION using the official vercel_blob library for reliable uploads.
from http.server import BaseHTTPRequestHandler
import json
from PIL import Image, ImageDraw, ImageFont
import requests
import io
import os
from urllib.parse import urlparse
from vercel_blob import put # <-- Import the new library's 'put' function

# --- CONFIGURATION (Unchanged) ---
LINE_1_CONFIG = {'fontSize': 150}
LINE_2_CONFIG = {'fontSize': 80}

# --- FONT SETUP (Unchanged) ---
FONT_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'public', 'fonts')
FONT_PATH_BOLD = os.path.join(FONT_DIR, 'Montserrat-Bold.ttf')
FONT_PATH_REGULAR = os.path.join(FONT_DIR, 'Montserrat-Regular.ttf')

# --- HELPER FUNCTIONS (Unchanged) ---
def load_fonts():
    """Loads fonts from the local project directory with fallbacks."""
    try:
        font_bold = ImageFont.truetype(FONT_PATH_BOLD, LINE_1_CONFIG['fontSize'])
        font_regular = ImageFont.truetype(FONT_PATH_REGULAR, LINE_2_CONFIG['fontSize'])
        print("✅ Custom fonts loaded successfully")
        return font_bold, font_regular
    except Exception as e:
        print(f"⚠️ Custom fonts failed, trying system fonts: {e}")
        system_fonts = ['/System/Library/Fonts/Arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 'arial.ttf']
        for font_path in system_fonts:
            try:
                font_bold = ImageFont.truetype(font_path, LINE_1_CONFIG['fontSize'])
                font_regular = ImageFont.truetype(font_path, LINE_2_CONFIG['fontSize'])
                print(f"✅ System fonts loaded: {font_path}")
                return font_bold, font_regular
            except: continue
        font_bold = ImageFont.load_default()
        font_regular = ImageFont.load_default()
        print("⚠️ Using default PIL fonts")
        return font_bold, font_regular

def add_text_to_image(image_bytes, line1, line2, font_bold, font_regular, style):
    """Adds text to the image and returns the final image bytes."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = img.convert("RGBA")
        draw = ImageDraw.Draw(img)
        width, height = img.size
        font_color = style.get('fontColor', '#706253')
        map_margin = style.get('mapMargin', {'top': 780, 'bottom': 780, 'left': 360, 'right': 360})
        
        if line1 and line1.strip():
            bbox1 = draw.textbbox((0, 0), line1, font=font_bold)
            text_width1 = bbox1[2] - bbox1[0]; text_height1 = bbox1[3] - bbox1[1]
            x1 = (width - text_width1) // 2
            y1 = (map_margin.get('top', 780) - text_height1) // 2
            draw.text((x1, max(20, y1)), line1, font=font_bold, fill=font_color)
            print(f"✅ Line 1 added at ({x1}, {y1})")
                
        if line2 and line2.strip():
            bbox2 = draw.textbbox((0, 0), line2, font=font_regular)
            text_width2 = bbox2[2] - bbox2[0]; text_height2 = bbox2[3] - bbox2[1]
            x2 = (width - text_width2) // 2
            map_bottom = height - map_margin.get('bottom', 780)
            y2 = map_bottom + (map_margin.get('bottom', 780) - text_height2) // 2
            draw.text((x2, y2), line2, font=font_regular, fill=font_color)
            print(f"✅ Line 2 added at ({x2}, {y2})")
        
        final_buffer = io.BytesIO()
        img.save(final_buffer, format='PNG', quality=95)
        return final_buffer.getvalue()

# --- MAIN HANDLER (Updated) ---
class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length)
            data = json.loads(post_data)

            image_url = data['imageUrl']
            line1 = data.get('line1', '')
            line2 = data.get('line2', '')
            style_config = data.get('style', {}) 
            print(f"🚀 Processing text overlay for: {image_url}")

            font_bold, font_regular = load_fonts()
            response = requests.get(image_url, timeout=30)
            response.raise_for_status()
            original_image_bytes = response.content
            print(f"📥 Downloaded original: {len(original_image_bytes)} bytes")

            final_image_bytes = add_text_to_image(
                original_image_bytes, line1, line2, font_bold, font_regular, style_config
            )
            print(f"🎨 Text added, final size: {len(final_image_bytes)} bytes")
            
            # --- NEW, SIMPLIFIED UPLOAD LOGIC ---
            print("📤 Overwriting original blob using vercel_blob library...")

            # Extract the pathname (e.g., "orders/1234.png") from the full URL
            parsed_url = urlparse(image_url)
            pathname = parsed_url.path.lstrip('/')

            # The library handles authentication automatically via the environment variable
            blob = put(
                pathname,
                final_image_bytes,
                {
                "addRandomSuffix": "false",
                "allowOverwrite": "true"
                },
            )
            
            final_url = blob['url'] # Get the final URL from the successful upload
            print(f"✅ Blob successfully overwritten. New URL: {final_url}")
            # --- END OF NEW LOGIC ---

            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({
                'status': 'success',
                'finalUrl': final_url,
                'message': 'Text added and original blob overwritten.'
            }).encode())

        except Exception as e:
            print(f"❌ Error: {e}")
            self.send_response(500)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({'status': 'error', 'error': str(e)}).encode())

    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-type', 'application/json')
        self.end_headers()
        self.wfile.write(json.dumps({'status': 'healthy'}).encode())