# Vercel Serverless Function (Python) - Shopify to Prodigi Order Pipeline
from http.server import BaseHTTPRequestHandler
import json
from PIL import Image, ImageDraw, ImageFont
import requests
import io
import os
from urllib.parse import urlparse
from vercel_blob import put

# --- CONFIGURATION ---
PRODIGI_API_KEY = os.environ.get("PRODIGI_API_KEY")
PRODIGI_API_URL = "https://api.prodigi.com/v4.0/Orders"

SKU_MAP = {
    "FPS-POSTER": {"sku": "GLOBAL-FAP-12X16"},
    "FPS-HANGER": {"sku": "POSTER-HANGER-40-12X16-LAND", "attributes": {"color": "natural"}},
    "FPS-CANVAS": {"sku" : "POSTER-HANGER-40-CAN-ROL-12X16-LAND", "attributes": {"color": "natural"}},
    "FPS-BOARD": {"sku": "GLOBAL-BOARD-11X14-STAND-2"},
}

# --- IMAGE AND FONT CONFIGURATION ---
CODES_FONT_SIZE, LINE_1_FONT_SIZE, LINE_2_FONT_SIZE = 300, 220, 120
CODES_X, CODES_Y = 360, 380
LINE_1_X, LINE_1_Y = 360, 2840
LINE_2_X, LINE_2_Y = 360, 3140

FONT_DIR = os.path.join(os.path.dirname(__file__), 'fonts')
FONT_PATH_BOLD = os.path.join(FONT_DIR, 'PlayfairDisplay-Regular.ttf')
FONT_PATH_REGULAR = os.path.join(FONT_DIR, 'Montserrat-Regular.ttf')

STYLE_MAP = {
    "Porcelain": {"fontColor": "#36454F"},
    "Heritage": {"fontColor": "#5C4033"},
    "Graphite": {"fontColor": "#000000"},
    "Nocturne": {"fontColor": "#F5F5F5"},
}


# --- HELPER FUNCTIONS ---

def load_fonts():
    try:
        font_bold = ImageFont.truetype(FONT_PATH_BOLD, LINE_1_FONT_SIZE)
        font_regular = ImageFont.truetype(FONT_PATH_REGULAR, LINE_2_FONT_SIZE)
        font_codes = ImageFont.truetype(FONT_PATH_REGULAR, CODES_FONT_SIZE)
        return font_bold, font_regular, font_codes
    except Exception as e:
        print(f"Error loading fonts: {e}")
        raise

# --- CORRECTED: Re-introducing the safety checks from your old working script ---
def add_text_to_image(image_bytes, line1, line2, airport1, airport2, font_bold, font_regular, font_codes, font_color):
    """Adds text to the image and returns the final image bytes."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = img.convert("RGBA")
        draw = ImageDraw.Draw(img)
        
        airportCodes = f"{airport1}.{airport2}"

        # Add Airport Codes (only if text exists)
        if airportCodes and airportCodes.strip() != ".":
            draw.text((CODES_X, CODES_Y), airportCodes, font=font_codes, fill=font_color)
        
        # Add Line 1 (only if text exists)
        if line1 and line1.strip():
            draw.text((LINE_1_X, LINE_1_Y), line1, font=font_bold, fill=font_color)
        
        # Add Line 2 (only if text exists)
        if line2 and line2.strip():
            draw.text((LINE_2_X, LINE_2_Y), line2, font=font_regular, fill=font_color)
        
        final_buffer = io.BytesIO()
        img.convert("RGB").save(final_buffer, format='JPEG', quality=95)
        return final_buffer.getvalue()

def create_prodigi_order(shipping_address, shopify_order, final_image_url, prodigi_sku, attributes=None):
    # This function is correct from our previous fixes
    item_data = {
        "sku": prodigi_sku,
        "copies": sum(item['quantity'] for item in shopify_order.get("line_items", [])),
        "sizing": "fillPrintArea",
        "assets": [{"printArea": "default", "url": final_image_url}]
    }
    if attributes:
        item_data['attributes'] = attributes
    prodigi_order_data = {
        "shippingMethod": "Standard",
        "recipient": {"name": shipping_address.get("name"), "address": { "line1": shipping_address.get("address1"),"line2": shipping_address.get("address2"),"postalOrZipCode": shipping_address.get("zip"),"countryCode": shipping_address.get("country_code"),"townOrCity": shipping_address.get("city"),"stateOrCounty": shipping_address.get("province_code")}},
        "items": [item_data]
    }
    headers = {"X-API-Key": PRODIGI_API_KEY, "Content-Type": "application/json", "Idempotency-Key": f"shopify-order-{shopify_order.get("order_number")}"}
    try:
        print("Attempting to send the following data to Prodigi:")
        print(json.dumps(prodigi_order_data, indent=2))
        response = requests.post(PRODIGI_API_URL, json=prodigi_order_data, headers=headers)
        if response.status_code >= 400:
            print(f"--- PRODIGI API ERROR ---\nStatus Code: {response.status_code}")
            try: print("Error Body:", response.json())
            except json.JSONDecodeError: print("Error Body (not JSON):", response.text)
            print(f"--- END PRODIGI API ERROR ---")
        response.raise_for_status()
        return response.json()
    except requests.exceptions.RequestException as e:
        print(f"A network-level error occurred: {e}")
        raise


# --- MAIN HANDLER ---
# --- MAIN HANDLER ---
class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length)
            data = json.loads(post_data)
            image_url = data.get('generatedImageUrl')
            shopify_order = data.get('shopifyOrder')

            if not image_url or not shopify_order:
                raise ValueError("Payload missing 'generatedImageUrl' or 'shopifyOrder'")

            print(f"Processing fulfillment for order: {shopify_order.get('name')}")
            
            line_item = shopify_order['line_items'][0]
            shopify_sku = line_item.get('sku')
            properties = {prop['name']: prop['value'] for prop in line_item.get('properties', [])}

            if not shopify_sku: raise ValueError("SKU missing from Shopify line item.")
            
            prodigi_sku_info = SKU_MAP.get(shopify_sku)
            if not prodigi_sku_info: raise ValueError(f"No Prodigi mapping for Shopify SKU: '{shopify_sku}'.")
            
            prodigi_sku = prodigi_sku_info.get("sku")
            # --- MODIFIED: Make a copy of attributes to allow for safe modification ---
            attributes = prodigi_sku_info.get("attributes", {}).copy()

            print(f"Shopify SKU '{shopify_sku}' mapped to Prodigi SKU '{prodigi_sku}'.")
            
            # --- NEW LOGIC: Extract style from variant_title and update attributes ---
            variant_title = line_item.get("variant_title", "")
            selected_style = 'Graphite'  # Default style if parsing fails
            if ' / ' in variant_title:
                try:
                    # Style is the first part, e.g., "Nocturne / The Scroll (Canvas Print with Wooden Hanger)"
                    selected_style = variant_title.split(" / ")[0]
                except IndexError:
                    print(f"[WARNING] Could not parse style from variant title: '{variant_title}'. Defaulting to Graphite.")
            else:
                print(f"[INFO] Variant title '{variant_title}' does not contain ' / '. Using default style.")

            # Check if we need to override the hanger color for the Nocturne style
            if selected_style == "Nocturne" and shopify_sku in ["FPS-HANGER", "FPS-CANVAS"]:
                print(f"[INFO] Nocturne style selected for {shopify_sku}. Overriding attribute color to 'black'.")
                attributes['color'] = 'black'
            # --- END NEW LOGIC ---

            # --- Text and Font Color Logic (now uses the correctly extracted style) ---
            print("--- [DEBUG] Text Content Verification ---")
            line1_text = properties.get('Line 1', '')
            line2_text = properties.get('Line 2', '')
            airport1_text = properties.get('Airport 1', '')
            airport2_text = properties.get('Airport 2', '')
            
            font_color_info = STYLE_MAP.get(selected_style)
            if not font_color_info:
                print(f"[WARNING] Style '{selected_style}' not found in STYLE_MAP. Defaulting font color.")
                font_color_val = '#000000' 
            else:
                font_color_val = font_color_info['fontColor']
            
            print(f"[DEBUG] Selected Style: '{selected_style}'")
            print(f"[DEBUG] Line 1: '{line1_text}'")
            print(f"[DEBUG] Line 2: '{line2_text}'")
            print(f"[DEBUG] Airports: '{airport1_text}' to '{airport2_text}'")
            print(f"[DEBUG] Font Color: '{font_color_val}'")
            print(f"[DEBUG] Final Prodigi Attributes: {attributes}")
            print("--- [DEBUG] End Verification ---")

            font_bold, font_regular, font_codes = load_fonts()
            original_image_bytes = requests.get(image_url, timeout=30).content
            
            final_image_bytes = add_text_to_image(
                original_image_bytes,
                line1_text, line2_text,
                airport1_text, airport2_text,
                font_bold, font_regular, font_codes,
                font_color_val
            )
            
            blob = put(urlparse(image_url).path.lstrip('/'), final_image_bytes, {"addRandomSuffix": "false", "allowOverwrite": "true"})
            final_url = blob['url']
            print(f"Final image with text uploaded: {final_url}")
            
            shipping_address = shopify_order.get("shipping_address")
            if not shipping_address: raise ValueError("Shipping address missing")
            
            # The modified 'attributes' dictionary is now passed here
            prodigi_response = create_prodigi_order(shipping_address, shopify_order, final_url, prodigi_sku, attributes)
            print(f"Prodigi order created: {prodigi_response.get('outcome')}")

            self.send_response(200); self.send_header('Content-type', 'application/json')
            self.end_headers(); self.wfile.write(json.dumps({'status': 'success', 'prodigiOutcome': prodigi_response.get('outcome')}).encode())

        except Exception as e:
            print(f"Error in Python fulfillment service: {e}")
            import traceback; traceback.print_exc()
            self.send_response(500); self.end_headers()
            self.wfile.write(json.dumps({'status': 'error', 'error': str(e)}).encode())

    def do_GET(self):
        self.send_response(200); self.send_header('Content-type', 'application/json')
        self.end_headers(); self.wfile.write(json.dumps({'status': 'healthy'}).encode())