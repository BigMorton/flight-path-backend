/**
 * Vercel Serverless Function: Base Poster Generator with Idempotency Protection
 * This version prevents duplicate processing of the same Shopify order
 */

// --- IMPORTS ---
import { put, list } from "@vercel/blob";
import Sharp from "sharp";
import { geoMercator, geoPath } from "d3-geo";

// In-memory cache for processed orders (resets on cold starts)
const processedOrders = new Set();

// ------------------ CONFIGURATION ------------------
const GEOAPIFY_API_KEY = process.env.GEOAPIFY_API_KEY || "0162fc7728614ac6b1b1eea1172c27de";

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
  vintage: {
    style: "osm-bright-smooth",
    customization: { "background": "#e9d8a6", "water": "#dce3e5", "boundary-land-level-2": "#b08968" },
    pathColor: "#706253", markerColor: "#8d7862", fontColor: '#706253', backgroundColor: '#faf3e0'
  },
  night: {
    style: "dark-matter",
    customization: { "background": "#0b121c", "water": "#1a2333", "boundary-land-level-2": "#4a5568" },
    pathColor: "#a0b3d1", markerColor: "#6c809d", fontColor: "#a0b3d1", backgroundColor: '#0b121c',
  },
  modern: {
    style: "positron",
    customization: { "background": "#f7fafc", "water": "#cbd5e0", "boundary-land-level-2": "#718096" },
    pathColor: "#4a5568", markerColor: "#718096", fontColor: '#4a5568', backgroundColor: '#f7fafc',
  }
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
  "bridge-railway-hatching": "none", "cablecar": "none", "cablecar-dash": "none", "boundary-land-level-4": "none",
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

// ------------------ IDEMPOTENCY FUNCTIONS ------------------

async function checkIfOrderProcessed(orderId) {
  // Check in-memory cache first (fast)
  if (processedOrders.has(orderId)) {
    console.log(`🔄 Order ${orderId} already processed (in-memory cache)`);
    return true;
  }
  
  // Check if blob exists (persistent across cold starts)
  try {
    const { blobs } = await list({ prefix: `orders/${orderId}.png` });
    if (blobs.length > 0) {
      console.log(`🔄 Order ${orderId} already processed (blob exists)`);
      processedOrders.add(orderId); // Add to cache
      return true;
    }
  } catch (error) {
    console.log(`⚠️ Error checking blob existence: ${error.message}`);
  }
  
  return false;
}

function markOrderAsProcessed(orderId) {
  processedOrders.add(orderId);
  console.log(`✅ Order ${orderId} marked as processed`);
}

// ------------------ MAIN HANDLER ------------------

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(200).send("Flight Path Backend is running. Please use POST for orders.");
  }

  try {
    const orderData = req.body || {};
    const orderId = orderData.id || `test-order-${Date.now()}`;
    
    console.log(`🚀 New request received for order: ${orderId}`);
    
    // IDEMPOTENCY CHECK - Skip if already processed
    if (await checkIfOrderProcessed(orderId)) {
      const existingUrl = `https://ekvwguvoujope9gh.public.blob.vercel-storage.com/orders/${orderId}.png`;
      return res.status(200).json({ 
        success: true, 
        imageUrl: existingUrl,
        message: "Order already processed, returning existing image"
      });
    }

    console.log(`✨ Processing new order: ${orderId}`);

    const properties = orderData.line_items?.[0]?.properties || [];
    const fromCode = properties.find((p) => p.name === "From")?.value;
    const toCode = properties.find((p) => p.name === "To")?.value;
    const styleName = properties.find((p) => p.name === "Style")?.value || "vintage";

    if (!fromCode || !toCode) throw new Error("Missing 'From' or 'To' airport codes.");
    console.log(`Processing flight: ${fromCode} -> ${toCode} with style '${styleName}'`);

    const airportData = getAirportDatabase();
    const fromAirport = airportData[fromCode];
    const toAirport = airportData[toCode];
    if (!fromAirport || !toAirport) throw new Error(`Invalid airport codes: ${fromCode} or ${toCode}.`);

    const style = MAP_STYLES[styleName] || MAP_STYLES.vintage;

    // Generate base poster
    const projection = createD3Projection(fromAirport, toAirport);
    const baseMapBuffer = await fetchBaseMapBuffer(projection, styleName);
    const mapOverlaySvg = generateMapOverlaySVG(projection, fromAirport, toAirport, styleName);
    const mapOverlayBuffer = await Sharp(Buffer.from(mapOverlaySvg)).png().toBuffer();

    const basePosterBuffer = await Sharp({
        create: {
          width: POSTER_CONFIG.width,
          height: POSTER_CONFIG.height,
          channels: 4,
          background: style.backgroundColor || POSTER_CONFIG.backgroundColor,
        },
      })
      .composite([
        { input: baseMapBuffer, top: POSTER_CONFIG.mapMargin.top, left: POSTER_CONFIG.mapMargin.left },
        { input: mapOverlayBuffer, top: POSTER_CONFIG.mapMargin.top, left: POSTER_CONFIG.mapMargin.left },
      ])
      .png({ quality: 95 })
      .toBuffer();

    // Upload base poster
    const filename = `orders/${orderId}.png`;
    const { url } = await put(filename, basePosterBuffer, {
      access: "public",
      contentType: "image/png",
      allowOverwrite: true,
    });

    console.log("✅ Base poster generated:", url);
    
    // Mark as processed BEFORE calling text service (to prevent race conditions)
    markOrderAsProcessed(orderId);

    // Add text overlay
    try {
      console.log("📝 Adding text overlay...");
      const textServiceUrl = new URL('/api/add_text', `https://${req.headers.host}`).toString();
      
      const line1Text = properties.find((p) => p.name === "Line 1")?.value || "";
      const line2Text = properties.find((p) => p.name === "Line 2")?.value || "";

      const textServicePayload = {
        imageUrl: url,
        line1: line1Text,
        line2: line2Text,
        style: {
            fontColor: style.fontColor || POSTER_CONFIG.fontColor,
            mapMargin: POSTER_CONFIG.mapMargin
        }
      };

      const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
      if (!blobToken) {
          throw new Error("BLOB_READ_WRITE_TOKEN not set");
      }

      const textServiceResponse = await fetch(textServiceUrl, {
        method: 'POST',
        headers: { 
            'Content-Type': 'application/json',
            'x-vercel-blob-read-write-token': blobToken
        },
        body: JSON.stringify(textServicePayload)
      });

      if (!textServiceResponse.ok) {
        const errorBody = await textServiceResponse.text();
        throw new Error(`Text service failed: ${errorBody}`);
      }
      
      const result = await textServiceResponse.json();
      console.log("✅ Text overlay completed:", result);

    } catch (textErr) {
      console.error("❌ Text overlay error:", textErr.message);
      // Continue - we at least have the base poster
    }

    return res.status(200).json({ success: true, imageUrl: url });

  } catch (err) {
    console.error("❌ FATAL ERROR:", err);
    return res.status(500).send(`Error: ${err.message}`);
  }
}

// ------------------ HELPER FUNCTIONS ------------------

function createD3Projection(fromAirport, toAirport) {
  const projection = geoMercator();
  const geoJsonFeature = { type: "MultiPoint", coordinates: [[fromAirport.lon, fromAirport.lat], [toAirport.lon, toAirport.lat]] };
  const padding = MAP_IMAGE_CONFIG.padding;
  projection.fitExtent(
    [[padding, padding], [MAP_IMAGE_CONFIG.width - padding, MAP_IMAGE_CONFIG.height - padding]],
    geoJsonFeature
  );
  return projection;
}

function generateMapOverlaySVG(projection, fromAirport, toAirport, styleName) {
  const style = MAP_STYLES[styleName] || MAP_STYLES.vintage;
  const flightPathGeoJson = { type: "LineString", coordinates: [[fromAirport.lon, fromAirport.lat], [toAirport.lon, toAirport.lat]] };
  const pathGenerator = geoPath().projection(projection);
  const pathData = pathGenerator(flightPathGeoJson);
  const pathLayer = `<path d="${pathData}" fill="none" stroke="${style.pathColor}" stroke-width="6" stroke-linecap="round" stroke-dasharray="12, 12" />`;
  const [fromX, fromY] = projection([fromAirport.lon, fromAirport.lat]);
  const [toX, toY] = projection([toAirport.lon, toAirport.lat]);
  const markerLayer = `<circle cx="${fromX}" cy="${fromY}" r="12" fill="${style.markerColor}" /><circle cx="${toX}" cy="${toY}" r="12" fill="${style.markerColor}" />`;

  return `<svg width="${MAP_IMAGE_CONFIG.width}" height="${MAP_IMAGE_CONFIG.height}" xmlns="http://www.w3.org/2000/svg">${pathLayer}${markerLayer}</svg>`;
}

async function fetchBaseMapBuffer(projection, styleName) {
  const topLeft = projection.invert([0, 0]);
  const bottomRight = projection.invert([MAP_IMAGE_CONFIG.width, MAP_IMAGE_CONFIG.height]);
  
  const [minLon, maxLat] = topLeft;
  const [maxLon, minLat] = bottomRight;

  const area = `rect:${minLon},${minLat},${maxLon},${maxLat}`;
  console.log(`Fetching map for area: ${area}`);
  
  const styleConfig = MAP_STYLES[styleName] || MAP_STYLES.vintage;
  const styleCustomization = Object.entries(styleConfig.customization)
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
    throw new Error(`Geoapify API error: ${response.status} ${response.statusText} - ${errorBody}`);
  }
  
  const buffer = Buffer.from(await response.arrayBuffer());
  console.log(`Map fetched: ${buffer.length} bytes`);
  return buffer;
}

function getAirportDatabase() {
  return {
    LHR: { name: "London Heathrow", lat: 51.47, lon: -0.4543 },
    JFK: { name: "New York JFK", lat: 40.6413, lon: -73.7781 },
    SYD: { name: "Sydney Airport", lat: -33.9461, lon: 151.1772 },
    HND: { name: "Tokyo Haneda", lat: 35.5494, lon: 139.7798 },
    DXB: { name: "Dubai International", lat: 25.2532, lon: 55.3657 },
    LAX: { name: "Los Angeles International", lat: 33.9416, lon: -118.4085 },
    SFO: { name: "San Francisco International", lat: 37.6213, lon: -122.379 },
    WAW: { name: "Warsaw Chopin", lat: 52.1657, lon: 20.9671 },
    ORD: { name: "Chicago O'Hare", lat: 41.9786, lon: -87.9048 },
    CDG: { name: "Paris Charles de Gaulle", lat: 49.0097, lon: 2.5479 },
    AMS: { name: "Amsterdam Schiphol", lat: 52.3086, lon: 4.7639 },
    FRA: { name: "Frankfurt", lat: 50.0379, lon: 8.5622 },
    IST: { name: "Istanbul", lat: 41.2753, lon: 28.7519 },
    SIN: { name: "Singapore Changi", lat: 1.3644, lon: 103.9915 },
    ICN: { name: "Seoul Incheon", lat: 37.4602, lon: 126.4407 },
    PEK: { name: "Beijing Capital", lat: 40.0801, lon: 116.5846 },
    MEX: { name: "Mexico City", lat: 19.4363, lon: -99.0721 },
    GRU: { name: "São Paulo Guarulhos", lat: -23.4356, lon: -46.4731 },
    JNB: { name: "Johannesburg", lat: -26.1367, lon: 28.242 },
    CAI: { name: "Cairo", lat: 30.1219, lon: 31.4056 }
  };
}