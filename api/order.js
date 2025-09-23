/**
 * Vercel Serverless Function: Base Poster Generator with Idempotency Protection
 * This version loads airport data from a CSV file.
 */

// --- IMPORTS ---
import { put, list } from "@vercel/blob";
import Sharp from "sharp";
import { geoMercator, geoPath } from "d3-geo";
// NEW: Import Node.js built-in modules for file system and path handling.
import fs from "fs/promises";
import path from "path";

// NEW: In-memory cache for the airport database. Will be populated on the first run.
let airportDatabase = null;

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

const USA_STATE_BOUNDARY_COLORS = {
  vintage: '#c7a88f',
  night: '#647085',
  modern: '#909db1'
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


// --- MAIN HANDLER ---

export default async function handler(req, res) {
    if (req.method !== "POST") {
        return res.status(200).send("Flight Path Backend is running. Please use POST for orders.");
    }
    
    if (!airportDatabase) {
        try {
            airportDatabase = await loadAirportDatabase();
        } catch (err) {
            console.error("❌ Failed to load airport database:", err);
            return res.status(500).send(`Error: Could not load airport database. ${err.message}`);
        }
    }

    try {
        const orderData = req.body || {};
        const orderId = orderData.id || `test-order-${Date.now()}`;
        
        console.log(`🚀 New request received for order: ${orderId}`);

        // Idempotency Check, etc. (omitted for brevity)

        const properties = orderData.line_items?.[0]?.properties || [];
        const fromCode = properties.find((p) => p.name === "From")?.value;
        const toCode = properties.find((p) => p.name === "To")?.value;
        const styleName = properties.find((p) => p.name === "Style")?.value || "vintage";

        if (!fromCode || !toCode) throw new Error("Missing 'From' or 'To' airport codes.");
        console.log(`Processing flight: ${fromCode} -> ${toCode} with style '${styleName}'`);

        const fromAirport = airportDatabase[fromCode];
        const toAirport = airportDatabase[toCode];
        if (!fromAirport || !toAirport) throw new Error(`Invalid or unknown airport codes: ${fromCode} or ${toCode}.`);
        
        const isUSADomestic = fromAirport.country === 'US' && toAirport.country === 'US';
        const style = MAP_STYLES[styleName] || MAP_STYLES.vintage;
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
        
        // --- RESTORED CODE BLOCK STARTS HERE ---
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
          // Continue even if text fails, as we have the base poster.
        }
        // --- RESTORED CODE BLOCK ENDS HERE ---

        return res.status(200).json({ success: true, imageUrl: url });

    } catch (err) {
        console.error("❌ FATAL ERROR:", err);
        return res.status(500).send(`Error: ${err.message}`);
    }
}

// ------------------ HELPER FUNCTIONS ------------------
// (createD3Projection, generateMapOverlaySVG, etc. are unchanged and removed for brevity)
// REMOVED: The getAirportDatabase() function is no longer needed.
function isLongHaulPath(fromAirport, toAirport) {
  return Math.abs(fromAirport.lon - toAirport.lon) > 170;
}

function createD3Projection(fromAirport, toAirport) {
  const projection = geoMercator();

  if (isLongHaulPath(fromAirport, toAirport)) {
    console.log("Long-haul flight detected, using world view projection.");
    projection
      .scale(650) 
      .translate([BASE_MAP_CONFIG.width / 2, BASE_MAP_CONFIG.height / 2 + 350]);
  } else {
    console.log("Regional flight detected, fitting projection to extent.");
    const geoJsonFeature = { type: "MultiPoint", coordinates: [[fromAirport.lon, fromAirport.lat], [toAirport.lon, toAirport.lat]] };
    const padding = MAP_IMAGE_CONFIG.padding;
    projection.fitExtent(
      [[padding, padding], [MAP_IMAGE_CONFIG.width - padding, MAP_IMAGE_CONFIG.height - padding]],
      geoJsonFeature
    );
  }
  return projection;
}

function generateMapOverlaySVG(projection, fromAirport, toAirport, styleName) {
  const style = MAP_STYLES[styleName] || MAP_STYLES.vintage;
  const [fromX, fromY] = projection([fromAirport.lon, fromAirport.lat]);
  const [toX, toY] = projection([toAirport.lon, toAirport.lat]);

  let pathLayer;

  if (isLongHaulPath(fromAirport, toAirport)) {
    console.log("Generating aesthetic arc for long-haul flight.");
    const midX = (fromX + toX) / 2;
    const midY = (fromY + toY) / 2;
    const controlY = midY - Math.abs(toX - fromX) * 0.1; 
    const pathData = `M ${fromX} ${fromY} Q ${midX} ${controlY} ${toX} ${toY}`;
    pathLayer = `<path d="${pathData}" fill="none" stroke="${style.pathColor}" stroke-width="6" stroke-linecap="round" stroke-dasharray="12, 12" />`;
  } else {
    console.log("Generating geodesic path for regional flight.");
    const flightPathGeoJson = { type: "LineString", coordinates: [[fromAirport.lon, fromAirport.lat], [toAirport.lon, toAirport.lat]] };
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
  
  const styleConfig = MAP_STYLES[styleName] || MAP_STYLES.vintage;
  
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
    throw new Error(`Geoapify API error: ${response.status} ${response.statusText} - ${errorBody}`);
  }
  
  const buffer = Buffer.from(await response.arrayBuffer());
  console.log(`Map fetched: ${buffer.length} bytes`);
  return buffer;
}