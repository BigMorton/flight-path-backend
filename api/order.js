/**
 * Vercel Serverless Function: Base Poster Generator with Idempotency Protection
 * This version loads airport data from a CSV file.
 */

// --- IMPORTS ---
import { put, list, head } from "@vercel/blob";
import Sharp from "sharp";
import { geoMercator, geoPath } from "d3-geo";
// NEW: Import Node.js built-in modules for file system and path handling.
import fs from "fs/promises";
import path from "path";
import emailjs from '@emailjs/nodejs';

// NEW: In-memory cache for the airport database. Will be populated on the first run.
let airportDatabase = null;

// ------------------ CONFIGURATION ------------------
const GEOAPIFY_API_KEY = process.env.GEOAPIFY_API_KEY || "0162fc7728614ac6b1b1eea1172c27de";

// Control Point Value
const CPV = 0.10;

const POSTER_CONFIG = {
  width: 4800,
  height: 3600,
  backgroundColor: '#faf3e0',
  mapMargin: { top: 780, right: 360, bottom: 780, left: 360 },
  fontColor: '#706253',
};

const MAP_IMAGE_CONFIG = {
  width: POSTER_CONFIG.width - POSTER_CONFIG.mapMargin.left - POSTER_CONFIG.mapMargin.right,
  height: POSTER_CONFIG.height - POSTER_CONFIG.mapMargin.top - POSTER_CONFIG.mapMargin.bottom,
  padding: 150
};

const BASE_MAP_CONFIG = { width: 4080, height: 2040, scaleFactor: 1 };

const MAP_STYLES = {
  Porcelain: {  
    style: "osm-bright-smooth",
    customization: { "background": "#f2f4f7", "water": "#d1dfff", "water-offset": "#d0d6db", "boundary-land-level-2": "#e0e0e0", "boundary-land-level-4": "none" },
    pathColor: "#36454F", markerColor: "#36454F", fontColor: '#36454F', backgroundColor: '#FFFFFF'
  },
  Heritage: {
    style: "osm-bright-smooth",
    customization: { "background": "#e4e9e1", "water": "#d5e0e5", "water-offset": "#bcc6cb", "boundary-land-level-2": "#c8cec4", "boundary-land-level-4": "none" },
    pathColor: "#5C4033", markerColor: "#5C4033", fontColor: '#5C4033', backgroundColor: '#FFFFFF' 
  },
  Graphite: {
    style: "osm-bright-smooth",
    customization: { "background": "#efefef", "water": "#d8dce0", "water-offset": "#c0c5c9", "boundary-land-level-2": "#d3d3d3", "boundary-land-level-4": "none" },
    pathColor: "#000000", markerColor: "#000000", fontColor: '#000000', backgroundColor: '#FFFFFF'
  },
  Nocturne: {
    style: "osm-bright-smooth",
    customization: { "background": "#3a3a3a", "water": "#2c3539", "water-offset": "#212121", "boundary-land-level-2": "#555555", "boundary-land-level-4": "none" },
    pathColor: "#F5F5F5", markerColor: "#F5F5F5", fontColor: '#F5F5F5', backgroundColor: '#212121'
  }
};


// THESE NEED CHANGING TO BE MORE VISIBLE
const USA_STATE_BOUNDARY_COLORS = {
  Porcelain: '#d1d5db',
  Heritage: '#c1c7c0',
  Graphite: '#cccccc',
  Nocturne: '#737373'
};

const HIDDEN_MAP_FEATURES = {
  "landcover-glacier": "none", "park": "none", "park-outline": "none", "landuse-cemetery": "none",
  "landuse-hospital": "none", "landuse-school": "none", "landuse-railway": "none", "landcover-wood": "none",
  "landcover-grass": "none", "landcover-grass-park": "none", "waterway_tunnel": "none", "waterway-other": "none",
  "waterway-stream-canal": "none", "waterway-river": "none", "landcover-ice-shelf": "none", "building": "none",
  "building-top": "none", "tunnel-service-track-casing": "none", "tunnel-minor-casing": "none", 
  "tunnel-secondary-tertiary-casing": "none", "tunnel-trunk-primary-casing": "none", "tunnel-motorway-casing": "none",
  "tunnel-path": "none", "tunnel-service-track": "none", "tunnel-minor": "none", "tunnel-secondary-tertiary": "none",
  "tunnel-trunk-primary": "none", "tunnel-motorway": "none", "tunnel-railway": "none", "ferry": "none",
  "aeroway-taxiway-casing": "none", "aeroway-runway-casing": "none", "aeroway-area": "none", "aeroway-taxiway": "none",
  "aeroway-runway": "none", "highway-area": "none", "highway-motorway-link-casing": "none", "highway-link-casing": "none",
  "highway-minor-casing": "none", "highway-secondary-tertiary-casing": "none", "highway-primary-casing": "none",
  "highway-trunk-casing": "none", "highway-motorway-casing": "none", "highway-path": "none", 
  "highway-motorway-link": "none", "highway-link": "none", "highway-minor": "none", "highway-secondary-tertiary": "none",
  "highway-primary": "none", "highway-trunk": "none", "highway-motorway": "none", "railway-transit": "none",
  "railway-transit-hatching": "none", "railway-service": "none", "railway-service-hatching": "none", "railway": "none",
  "railway-hatching": "none", "bridge-motorway-link-casing": "none", "bridge-link-casing": "none",
  "bridge-secondary-tertiary-casing": "none", "bridge-trunk-primary-casing": "none", "bridge-motorway-casing": "none",
  "bridge-path-casing": "none", "bridge-path": "none", "bridge-motorway-link": "none", "bridge-link": "none",
  "bridge-secondary-tertiary": "none", "bridge-trunk-primary": "none", "bridge-motorway": "none", "bridge-railway": "none",
  "bridge-railway-hatching": "none", "cablecar": "none", "cablecar-dash": "none",
  "boundary-land-disputed": "none", "boundary-water": "none", "waterway-name": "none", "water-name-lakeline": "none",
  "water-name-other": "none", "poi-level-3": "none", "poi-level-2": "none", "poi-level-1": "none", "poi-railway": "none",
  "road_oneway": "none", "road_oneway_opposite": "none", "highway-name-path": "none", "highway-name-minor": "none",
  "highway-name-major": "none", "highway-shield": "none", "highway-shield-us-interstate": "none", 
  "highway-shield-us-other": "none", "airport-label-major": "none", "place-other": "none", "place-village": "none",
  "place-town": "none", "place-city": "none", "place-city-capital": "none", "place-country-other": "none",
  "place-country-3": "none", "place-country-2": "none", "place-country-1": "none", "place-continent": "none",
  "omt_watermark": "none"
};

Object.values(MAP_STYLES).forEach(style => Object.assign(style.customization, HIDDEN_MAP_FEATURES));

// --- DATA LOADING ---

// NEW: This function reads the CSV and transforms it into a searchable object.
// NEW: This function reads the CSV and transforms it into a searchable object.
async function loadAirportDatabase() {
    console.log("✈️ Loading airport database from CSV...");
    // Construct the file path relative to the project root.
    const filePath = path.join(process.cwd(), 'public', 'data', 'iata-icao.csv');
    const fileContent = await fs.readFile(filePath, 'utf8');
    const lines = fileContent.split('\n');
    
    // Get header to find column indexes dynamically.
    // MODIFIED: Added .replace(/"/g, '') to remove quotes from the header names.
    const header = lines[0].split(',').map(h => h.trim().replace(/"/g, ''));
    
    // MODIFIED: Using the exact header names from your CSV file.
    const iataIndex = header.indexOf('iata');
    const latIndex = header.indexOf('latitude');
    const lonIndex = header.indexOf('longitude');
    const countryIndex = header.indexOf('country_code');

    if ([iataIndex, latIndex, lonIndex, countryIndex].includes(-1)) {
        console.error("Detected headers:", header); // Log the headers we found for debugging.
        throw new Error("CSV header is missing one of the required columns: iata, latitude, longitude, country_code");
    }

    const db = {};
    // Start from the second line to skip the header.
    for (let i = 1; i < lines.length; i++) {
        // MODIFIED: Also remove quotes from the data columns.
        const columns = lines[i].split(',').map(col => col.trim().replace(/"/g, ''));
        const iata = columns[iataIndex];
        
        // Ensure the line has data and a valid IATA code.
        if (iata && columns.length > Math.max(latIndex, lonIndex, countryIndex)) {
            db[iata] = {
                lat: parseFloat(columns[latIndex]),
                lon: parseFloat(columns[lonIndex]),
                country: columns[countryIndex]
            };
        }
    }
    console.log(`✅ Airport database loaded with ${Object.keys(db).length} entries.`);
    return db;
}

async function sendMultiItemAlert(orderId, itemCount, orderData) {
    try {
        const shopDomain = orderData.order_status_url?.split('/')[2] || 'shop';
        const orderUrl = `https://${shopDomain}/admin/orders/${orderData.id}`;
        
        const templateParams = {
            order_id: orderId,
            item_count: itemCount,
            order_url: orderUrl,
            to_email: process.env.EMAILJS_RECIPIENT_EMAIL
        };

        await emailjs.send(
            process.env.EMAILJS_SERVICE_ID,
            process.env.EMAILJS_TEMPLATE_ID,
            templateParams,
            {
                publicKey: process.env.EMAILJS_PUBLIC_KEY,
            }
        );
        
        console.log(`📧 Email alert sent for multi-item order ${orderId}`);
        return true;
    } catch (error) {
        console.error('❌ Failed to send email alert:', error);
        return false;
    }
}

// --- MAIN HANDLER ---

export default async function handler(req, res) {
    if (req.method !== "POST") {
        return res.status(200).send("Flight Path Backend is running. Please use POST for orders.");
    }

    // --- IDEMPOTENCY CHECK USING SHOPIFY'S GUIDELINE ---
    const webhookId = req.headers['x-shopify-webhook-id'];
    if (!webhookId) {
        // This should rarely happen, but it's good practice to handle it.
        console.warn("⚠️ Warning: X-Shopify-Webhook-Id header not found. Proceeding without idempotency check.");
    } else {
        const lockfilePath = `webhooks/processed/${webhookId}.lock`;

        try {
            await head(lockfilePath);
            
            console.log(`🔄 Duplicate webhook received (ID: ${webhookId}). Skipping.`);
            return res.status(200).json({ success: true, message: "Duplicate webhook ignored." });

        } catch (error) {
            // --- NEW: DIAGNOSTIC LOGGING ---
            // Let's print the error object to see its actual structure.
            console.log("--- [DEBUG] START ERROR INSPECTION ---");
            console.log("[DEBUG] ERROR OBJECT:", JSON.stringify(error, null, 2));
            console.log("[DEBUG] ERROR NAME:", error.name);
            console.log("[DEBUG] ERROR CODE:", error.code);
            console.log("[DEBUG] ERROR STATUS CODE:", error.statusCode);
            console.log("--- [DEBUG] END ERROR INSPECTION ---");

            // Check for the specific error name thrown by the Vercel Blob SDK.
            if (error.message && error.message.includes('The requested blob does not exist')) {
                // This is the expected "error" for a new webhook. It means we can proceed.
                await put(lockfilePath, `Processed at: ${new Date().toISOString()}`, { access: 'public' });
                console.log(`✅ New webhook received (ID: ${webhookId}). Lock file created. Starting processing.`);
            } else {
                // Any other error is unexpected and should stop the process.
                console.error("❌ Unexpected error checking for webhook lock file:", error.message);
                return res.status(500).json({ error: "Could not verify webhook idempotency." });
            }
        }
    }
    // --- END OF IDEMPOTENCY CHECK ---


    // If we've reached this point, it's a new webhook and we can start the heavy work.
    if (!airportDatabase) {
        try {
            airportDatabase = await loadAirportDatabase();
        } catch (err) {
            console.error("❌ Failed to load airport database:", err);
            return res.status(500).json({ error: `Could not load airport database: ${err.message}` });
        }
    }

    try {
        const orderData = req.body || {};
        const orderId = orderData.order_number;
        
        if (!orderId) {
            throw new Error("Shopify Order ID not found in webhook body.");
        }

        console.log(`🚀 Processing started for order: ${orderId}`);

        // NEW: Check for multiple items
        const itemCount = orderData.line_items?.length || 0;
        if (itemCount > 1) {
            console.log(`⚠️ Order ${orderId} contains ${itemCount} items. Skipping automated processing.`);
            await sendMultiItemAlert(orderId, itemCount, orderData);
            return res.status(200).json({ 
                success: true, 
                message: "Multi-item order requires manual processing. Alert sent." 
            });
        }

        console.log(`✅ Order ${orderId} contains 1 item. Proceeding with automated processing.`);
        

        // Idempotency Check, etc. (omitted for brevity)

        // RETRIEVE VALUES FROM SHOPIFY ORDER
        const properties = orderData.line_items?.[0]?.properties || [];

        // Safely find the value, convert it to uppercase, or fall back to an empty string.
        const fromCode = properties.find((p) => p.name === "Airport 1")?.value?.toUpperCase() || '';
        const toCode = properties.find((p) => p.name === "Airport 2")?.value?.toUpperCase() || '';

        const variantTitle = orderData.line_items?.[0]?.variant_title || '';
        
        let styleName = 'Graphite'; // Default style if parsing fails

        if (variantTitle.includes(' / ')) {
            // Split the title and take the first part (the style)
            const styleNameRaw = variantTitle.split(' / ')[0].trim().toLowerCase();
            // Capitalize the first letter to match the MAP_STYLES keys
            styleName = styleNameRaw.charAt(0).toUpperCase() + styleNameRaw.slice(1);
        } else {
            console.warn(`[WARNING] Could not parse style from variant title: '${variantTitle}'. Defaulting to Graphite.`);
        }

        if (!fromCode || !toCode) throw new Error("Missing 'From' or 'To' airport codes.");
        console.log(`Processing flight: ${fromCode} -> ${toCode} with style '${styleName}'`);

        const fromAirport = airportDatabase[fromCode];
        const toAirport = airportDatabase[toCode];
        if (!fromAirport || !toAirport) throw new Error(`Invalid or unknown airport codes: ${fromCode} or ${toCode}.`);
        
        const isUSADomestic = fromAirport.country === 'US' && toAirport.country === 'US';
        const style = MAP_STYLES[styleName];
        const projection = createD3Projection(fromAirport, toAirport);
        const baseMapBuffer = await fetchBaseMapBuffer(projection, styleName, isUSADomestic);
        const mapOverlaySvg = generateMapOverlaySVG(projection, fromAirport, toAirport, styleName);
        const mapOverlayBuffer = await Sharp(Buffer.from(mapOverlaySvg)).png().toBuffer();

        const basePosterBuffer = await Sharp({
            create: { width: POSTER_CONFIG.width, height: POSTER_CONFIG.height, channels: 4, background: style.backgroundColor || POSTER_CONFIG.backgroundColor, },
          })
          .composite([
            { input: baseMapBuffer, top: POSTER_CONFIG.mapMargin.top, left: POSTER_CONFIG.mapMargin.left },
            { input: mapOverlayBuffer, top: POSTER_CONFIG.mapMargin.top, left: POSTER_CONFIG.mapMargin.left },
          ])
          .png({ quality: 95 })
          .toBuffer();

        const filename = `orders/${orderId}.png`;
        const { url } = await put(filename, basePosterBuffer, { access: "public", contentType: "image/png", allowOverwrite: true, });

        console.log("✅ Base poster generated:", url);
        console.log("📞 Calling Python fulfillment service...");

        // The endpoint of your Python script. Let's rename it to be more descriptive.
        const fulfillmentServiceUrl = new URL('/api/fulfill_order', `https://${req.headers.host}`).toString();
        
        // --- IMPORTANT CHANGE HERE ---
        // Create a new payload that includes BOTH the new image URL
        // and the original Shopify order data.
        const fulfillmentPayload = {
            generatedImageUrl: url, // The URL of the map image you just created
            shopifyOrder: orderData // The full, original Shopify webhook body
        };

        const fulfillmentResponse = await fetch(fulfillmentServiceUrl, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                // You can add a simple shared secret for internal service-to-service auth if desired
                // 'X-Internal-Secret': process.env.INTERNAL_SECRET 
            },
            body: JSON.stringify(fulfillmentPayload)
        });

        if (!fulfillmentResponse.ok) {
            const errorBody = await fulfillmentResponse.text();
            // Even if fulfillment fails, we respond 200 to Shopify to prevent retries,
            // but log the critical error for investigation.
            console.error(`❌ CRITICAL: Python fulfillment service failed: ${errorBody}`);
        } else {
            const result = await fulfillmentResponse.json();
            console.log("✅ Python fulfillment service completed:", result);
        }
        
        // Always respond to Shopify with success so it doesn't keep resending the webhook.
        // Errors are logged internally for you to handle.
        return res.status(200).json({ success: true, message: "Webhook processed." });
        

    } catch (err) {
        console.error("❌ FATAL ERROR:", err);
        return res.status(200).json({ success: false, error: `Processing failed: ${err.message}` });
    }
}

// ------------------ HELPER FUNCTIONS ------------------
// (createD3Projection, generateMapOverlaySVG, etc. are unchanged and removed for brevity)
// REMOVED: The getAirportDatabase() function is no longer needed.
function isLongHaulPath(fromAirport, toAirport) {
  return Math.abs(fromAirport.lon - toAirport.lon) > 120;
}

// Replace your createD3Projection function with this version

function createD3Projection(fromAirport, toAirport) {
  const projection = geoMercator();

  if (isLongHaulPath(fromAirport, toAirport)) {
    console.log("Long-haul flight detected, using world view projection.");
    
    // Calculate the control point for the bezier curve
    const midLon = (fromAirport.lon + toAirport.lon) / 2;
    const midLat = (fromAirport.lat + toAirport.lat) / 2;
    
    // The control point needs to be offset perpendicular to the flight path
    // This is an approximation - the actual curve peak
    const latSpan = Math.abs(toAirport.lat - fromAirport.lat);
    const lonSpan = Math.abs(toAirport.lon - fromAirport.lon);
    
    // Offset the control point northward (for the arc peak)
    // Use a percentage of the span for the offset
    const controlPointOffset = Math.max(latSpan, lonSpan) * CPV;
    const controlLat = midLat + controlPointOffset;
    
    // Create a MultiPoint feature that includes the control point
    const geoJsonFeature = {
      type: "MultiPoint",
      coordinates: [
        [fromAirport.lon, fromAirport.lat],
        [midLon, controlLat], // Include the curve's peak
        [toAirport.lon, toAirport.lat]
      ]
    };
    
    const padding = MAP_IMAGE_CONFIG.padding;
    projection.fitExtent(
      [[padding, padding], [MAP_IMAGE_CONFIG.width - padding, MAP_IMAGE_CONFIG.height - padding]],
      geoJsonFeature
    );
    
  } else {
    console.log("Regional flight detected, fitting projection to extent.");
    const geoJsonFeature = {
      type: "MultiPoint",
      coordinates: [
        [fromAirport.lon, fromAirport.lat],
        [toAirport.lon, toAirport.lat]
      ]
    };
    const padding = MAP_IMAGE_CONFIG.padding;
    projection.fitExtent(
      [[padding, padding], [MAP_IMAGE_CONFIG.width - padding, MAP_IMAGE_CONFIG.height - padding]],
      geoJsonFeature
    );
  }
  return projection;
}

// Also update your generateMapOverlaySVG to use the same control point calculation
function generateMapOverlaySVG(projection, fromAirport, toAirport, styleName) {
  const style = MAP_STYLES[styleName];
  const [fromX, fromY] = projection([fromAirport.lon, fromAirport.lat]);
  const [toX, toY] = projection([toAirport.lon, toAirport.lat]);

  let pathLayer;

  if (isLongHaulPath(fromAirport, toAirport)) {
    console.log("Generating aesthetic arc for long-haul flight.");
    
    // Use the same control point calculation as in createD3Projection
    const midLon = (fromAirport.lon + toAirport.lon) / 2;
    const midLat = (fromAirport.lat + toAirport.lat) / 2;
    const latSpan = Math.abs(toAirport.lat - fromAirport.lat);
    const lonSpan = Math.abs(toAirport.lon - fromAirport.lon);
    //"VALUE ON LINE BELOW IS BEING CHANGED FOR TESTING"
    const controlPointOffset = Math.max(latSpan, lonSpan) * CPV;
    const controlLat = midLat + controlPointOffset;
    
    // Project the control point
    const [controlX, controlY] = projection([midLon, controlLat]);
    
    const pathData = `M ${fromX} ${fromY} Q ${controlX} ${controlY} ${toX} ${toY}`;
    pathLayer = `<path d="${pathData}" fill="none" stroke="${style.pathColor}" stroke-width="6" stroke-linecap="round" stroke-dasharray="12, 12" />`;
  } else {
    console.log("Generating geodesic path for regional flight.");
    const flightPathGeoJson = {
      type: "LineString",
      coordinates: [
        [fromAirport.lon, fromAirport.lat],
        [toAirport.lon, toAirport.lat]
      ]
    };
    const pathGenerator = geoPath().projection(projection);
    const pathData = pathGenerator(flightPathGeoJson);
    pathLayer = `<path d="${pathData}" fill="none" stroke="${style.pathColor}" stroke-width="6" stroke-linecap="round" stroke-dasharray="12, 12" />`;
  }

  const markerLayer = `<circle cx="${fromX}" cy="${fromY}" r="12" fill="${style.markerColor}" /><circle cx="${toX}" cy="${toY}" r="12" fill="${style.markerColor}" />`;

  return `<svg width="${MAP_IMAGE_CONFIG.width}" height="${MAP_IMAGE_CONFIG.height}" xmlns="http://www.w3.org/2000/svg">${pathLayer}${markerLayer}</svg>`;
}

async function fetchBaseMapBuffer(projection, styleName, isUSADomestic) {
  const topLeft = projection.invert([0, 0]);
  const bottomRight = projection.invert([MAP_IMAGE_CONFIG.width, MAP_IMAGE_CONFIG.height]);
  
  const [minLon, maxLat] = topLeft;
  const [maxLon, minLat] = bottomRight;

  const area = `rect:${minLon},${minLat},${maxLon},${maxLat}`;
  console.log(`Fetching map for area: ${area}`);
  
  const styleConfig = MAP_STYLES[styleName];
  
  const styleCustomizationObject = { ...styleConfig.customization };

  if (isUSADomestic) {
    console.log("USA domestic flight detected: enabling state boundaries.");
    styleCustomizationObject['boundary-land-level-4'] = USA_STATE_BOUNDARY_COLORS[styleName];
  }

  const styleCustomization = Object.entries(styleCustomizationObject)
    .map(([key, value]) => `${key}:${value}`)
    .join('|');

  const url = new URL('https://maps.geoapify.com/v1/staticmap');
  url.searchParams.append('style', styleConfig.style);
  url.searchParams.append('width', BASE_MAP_CONFIG.width);
  url.searchParams.append('height', BASE_MAP_CONFIG.height);
  url.searchParams.append('area', area); 
  url.searchParams.append('styleCustomization', styleCustomization);
  url.searchParams.append('scaleFactor', BASE_MAP_CONFIG.scaleFactor);
  url.searchParams.append('apiKey', GEOAPIFY_API_KEY);

  const response = await fetch(url.toString());
  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Geoapify API error: ${response.status} ${response.statusText} - ${errorBody} - ${styleCustomization}`);
  }
  
  const buffer = Buffer.from(await response.arrayBuffer());
  console.log(`Map fetched: ${buffer.length} bytes`);
  return buffer;
}