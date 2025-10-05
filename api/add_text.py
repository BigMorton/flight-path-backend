# Vercel Serverless Function (Python) - Text Overlay Service
from http.server import BaseHTTPRequestHandler
import json
from PIL import Image, ImageDraw, ImageFont
import requests
import io
import os
from urllib.parse import urlparse
from vercel_blob import put

# --- CONFIGURATION (Hardcoded) ---
CODES_FONT_SIZE = 300
LINE_1_FONT_SIZE = 220
LINE_2_FONT_SIZE = 120

# Fixed positions for text
CODES_X = 360
CODES_Y = 380
LINE_1_X = 360
LINE_1_Y = 2840
LINE_2_X = 360
LINE_2_Y = 3140

# --- FONT SETUP ---
# --- FONT SETUP ---
FONT_DIR = os.path.join(os.path.dirname(__file__), 'fonts')
# BOLD = Serif for now
FONT_PATH_BOLD = os.path.join(FONT_DIR, 'PlayfairDisplay-Regular.ttf')
FONT_PATH_REGULAR = os.path.join(FONT_DIR, 'Montserrat-Regular.ttf')

# --- HELPER FUNCTIONS ---
def load_fonts():
    """Loads fonts from the local project directory."""
    print(f"Looking for fonts in: {FONT_DIR}")
    print(f"Bold font path: {FONT_PATH_BOLD}")
    print(f"Regular font path: {FONT_PATH_REGULAR}")
    
    # Check if font files exist
    if not os.path.exists(FONT_PATH_BOLD):
        raise FileNotFoundError(f"Bold font not found at {FONT_PATH_BOLD}")
    if not os.path.exists(FONT_PATH_REGULAR):
        raise FileNotFoundError(f"Regular font not found at {FONT_PATH_REGULAR}")
    
    try:
        font_bold = ImageFont.truetype(FONT_PATH_BOLD, LINE_1_FONT_SIZE)
        font_regular = ImageFont.truetype(FONT_PATH_REGULAR, LINE_2_FONT_SIZE)
        font_codes = ImageFont.truetype(FONT_PATH_REGULAR, CODES_FONT_SIZE)
        print(f"Fonts loaded successfully - Bold: {LINE_1_FONT_SIZE}px, Regular: {LINE_2_FONT_SIZE}px")
        return font_bold, font_regular, font_codes
    except Exception as e:
        print(f"Error loading fonts: {e}")
        raise

def add_text_to_image(image_bytes, line1, line2, airport1, airport2, font_bold, font_regular, font_codes, font_color):
    """Adds text to the image and returns the final image bytes."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = img.convert("RGBA")
        draw = ImageDraw.Draw(img)
        width, height = img.size
        
        print(f"Image size: {width}x{height}")
        print(f"Font color: {font_color}")
        print(f"Line 1 text: '{line1}'")
        print(f"Line 2 text: '{line2}'")

        airportCodes = airport1 + "." + airport2

        # Add Airport Codes (top text with bold font)
        if airportCodes and airportCodes.strip():
            draw.text((CODES_X, CODES_Y), airportCodes, font=font_codes, fill=font_color)
            print(f"Line 1 added at ({CODES_X}, {CODES_Y}) with size {CODES_FONT_SIZE}px")
        
        # Add Line 1 (top text with bold font)
        if line1 and line1.strip():
            draw.text((LINE_1_X, LINE_1_Y), line1, font=font_bold, fill=font_color)
            print(f"Line 1 added at ({LINE_1_X}, {LINE_1_Y}) with size {LINE_1_FONT_SIZE}px")
        
        # Add Line 2 (bottom text with regular font)
        if line2 and line2.strip():
            draw.text((LINE_2_X, LINE_2_Y), line2, font=font_regular, fill=font_color)
            print(f"Line 2 added at ({LINE_2_X}, {LINE_2_Y}) with size {LINE_2_FONT_SIZE}px")
        
        # Save to buffer
        final_buffer = io.BytesIO()
        img = img.convert("RGB")
        img.save(final_buffer, format='JPEG', quality=95)
        return final_buffer.getvalue()

# --- MAIN HANDLER ---
class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            # Parse request
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length)
            data = json.loads(post_data)

            image_url = data['imageUrl']
            airport1 = data.get('airport1', '')
            airport2 = data.get('airport2', '')
            line1 = data.get('line1', '')
            line2 = data.get('line2', '')
            style_config = data.get('style', {})
            font_color = style_config.get('fontColor', '#706253')
            
            print(f"Processing text overlay for: {image_url}")

            # Load fonts
            font_bold, font_regular, font_codes = load_fonts()
            
            # Download original image
            response = requests.get(image_url, timeout=30)
            response.raise_for_status()
            original_image_bytes = response.content
            print(f"Downloaded original: {len(original_image_bytes)} bytes")

            # Add text to image
            final_image_bytes = add_text_to_image(
                original_image_bytes, line1, line2, airport1, airport2, font_bold, font_regular, font_codes, font_color
            )
            print(f"Text added, final size: {len(final_image_bytes)} bytes")
            
            # Upload to Vercel Blob
            parsed_url = urlparse(image_url)
            pathname = parsed_url.path.lstrip('/')

            blob = put(
                pathname,
                final_image_bytes,
                {
                    "addRandomSuffix": "false",
                    "allowOverwrite": "true"
                },
            )
            
            final_url = blob['url']
            print(f"Blob overwritten successfully: {final_url}")

            # Send response
            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({
                'status': 'success',
                'finalUrl': final_url,
                'message': 'Text added and original blob overwritten.'
            }).encode())

        except Exception as e:
            print(f"Error: {e}")
            import traceback
            traceback.print_exc()
            
            self.send_response(500)
            self.send_header('Content-type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({
                'status': 'error', 
                'error': str(e)
            }).encode())

    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-type', 'application/json')
        self.end_headers()
        self.wfile.write(json.dumps({'status': 'healthy'}).encode())