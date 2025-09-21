// ESM MODULE VERSION — Using Geoapify Static Map API
import { put } from "@vercel/blob";
import Sharp from "sharp";
import * as turf from "@turf/turf";
// FIXED: Remove require() for ESM module
// const fs = require('fs');

// ------------------ CONFIG ------------------
const GEOAPIFY_API_KEY = process.env.GEOAPIFY_API_KEY || "0162fc7728614ac6b1b1eea1172c27de";

const EARTH_RADIUS = 6378137;
const EARTH_CIRCUMFERENCE = 2 * Math.PI * EARTH_RADIUS;

// Map dimensions (2x scale for high DPI)
const MAP_CONFIG = {
  width: 4080,
  height: 2040,
  scaleFactor: 2,
  finalWidth: 4800,   // 16" @ 300dpi
  finalHeight: 2400   // 12" @ 300dpi
};

// Style configurations for different themes
const MAP_STYLES = {
  vintage: {
    style: "osm-bright-smooth",
    customization: {
      "background": "#e9d8a6",
      "water": "#dce3e5",
      "boundary-land-level-2": "#b08968",
      // All features to hide (same for all styles)
      "landcover-glacier": "none",
      "park": "none",
      "park-outline": "none",
      "landuse-cemetery": "none",
      "landuse-hospital": "none",
      "landuse-school": "none",
      "landuse-railway": "none",
      "landcover-wood": "none",
      "landcover-grass": "none",
      "landcover-grass-park": "none",
      "waterway_tunnel": "none",
      "waterway-other": "none",
      "waterway-stream-canal": "none",
      "waterway-river": "none",
      "landcover-ice-shelf": "none",
      "building": "none",
      "building-top": "none",
      "tunnel-service-track-casing": "none",
      "tunnel-minor-casing": "none",
      "tunnel-secondary-tertiary-casing": "none",
      "tunnel-trunk-primary-casing": "none",
      "tunnel-motorway-casing": "none",
      "tunnel-path": "none",
      "tunnel-service-track": "none",
      "tunnel-minor": "none",
      "tunnel-secondary-tertiary": "none",
      "tunnel-trunk-primary": "none",
      "tunnel-motorway": "none",
      "tunnel-railway": "none",
      "ferry": "none",
      "aeroway-taxiway-casing": "none",
      "aeroway-runway-casing": "none",
      "aeroway-area": "none",
      "aeroway-taxiway": "none",
      "aeroway-runway": "none",
      "highway-area": "none",
      "highway-motorway-link-casing": "none",
      "highway-link-casing": "none",
      "highway-minor-casing": "none",
      "highway-secondary-tertiary-casing": "none",
      "highway-primary-casing": "none",
      "highway-trunk-casing": "none",
      "highway-motorway-casing": "none",
      "highway-path": "none",
      "highway-motorway-link": "none",
      "highway-link": "none",
      "highway-minor": "none",
      "highway-secondary-tertiary": "none",
      "highway-primary": "none",
      "highway-trunk": "none",
      "highway-motorway": "none",
      "railway-transit": "none",
      "railway-transit-hatching": "none",
      "railway-service": "none",
      "railway-service-hatching": "none",
      "railway": "none",
      "railway-hatching": "none",
      "bridge-motorway-link-casing": "none",
      "bridge-link-casing": "none",
      "bridge-secondary-tertiary-casing": "none",
      "bridge-trunk-primary-casing": "none",
      "bridge-motorway-casing": "none",
      "bridge-path-casing": "none",
      "bridge-path": "none",
      "bridge-motorway-link": "none",
      "bridge-link": "none",
      "bridge-secondary-tertiary": "none",
      "bridge-trunk-primary": "none",
      "bridge-motorway": "none",
      "bridge-railway": "none",
      "bridge-railway-hatching": "none",
      "cablecar": "none",
      "cablecar-dash": "none",
      "boundary-land-level-4": "none",
      "boundary-land-disputed": "none",
      "boundary-water": "none",
      "waterway-name": "none",
      "water-name-lakeline": "none",
      "water-name-other": "none",
      "poi-level-3": "none",
      "poi-level-2": "none",
      "poi-level-1": "none",
      "poi-railway": "none",
      "road_oneway": "none",
      "road_oneway_opposite": "none",
      "highway-name-path": "none",
      "highway-name-minor": "none",
      "highway-name-major": "none",
      "highway-shield": "none",
      "highway-shield-us-interstate": "none",
      "highway-shield-us-other": "none",
      "airport-label-major": "none",
      "place-other": "none",
      "place-village": "none",
      "place-town": "none",
      "place-city": "none",
      "place-city-capital": "none",
      "place-country-other": "none",
      "place-country-3": "none",
      "place-country-2": "none",
      "place-country-1": "none",
      "place-continent": "none",
      "omt_watermark": "none"
    }
  },
  night: {
    style: "dark-matter",
    customization: {
      "background": "#0b121c",
      "water": "#1a2633",
      "boundary-land-level-2": "#4a5568",
    }
  },
  modern: {
    style: "positron",
    customization: {
      "background": "#f7fafc",
      "water": "#cbd5e0",
      "boundary-land-level-2": "#718096",
    }
  }
};

// Copy the "none" features to all styles to avoid repetition
Object.keys(MAP_STYLES).forEach(styleName => {
  if (styleName !== 'vintage') {
    const vintageNones = Object.entries(MAP_STYLES.vintage.customization)
      .filter(([_, value]) => value === 'none');
    vintageNones.forEach(([key, value]) => {
      MAP_STYLES[styleName].customization[key] = value;
    });
  }
});

// ------------------ VERCEL HANDLER ------------------
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(200).send("Flight Path Backend is running.");
  }

  try {
    // Extract order data from Shopify webhook
    const orderData = req.body || {};
    const orderId = orderData.id || `no-id-${Date.now()}`;

    console.log(`--- New Order Received: ${orderId} ---`);

    // Extract personalization properties for custom map
    const properties = orderData.line_items?.[0]?.properties || [];
    const fromCode = properties.find((p) => p.name === "From")?.value;
    const toCode = properties.find((p) => p.name === "To")?.value;
    const style = properties.find((p) => p.name === "Style")?.value || "vintage";

    // Validate required properties
    if (!fromCode || !toCode) {
      throw new Error("Missing required properties (From, To).");
    }

    console.log(`Processing: ${fromCode} -> ${toCode} (${style})`);

    // Resolve airport coordinates
    const airportData = getAirportDatabase();
    const fromAirport = airportData[fromCode];
    const toAirport = airportData[toCode];
    
    if (!fromAirport || !toAirport) {
      throw new Error(`Invalid airport codes: ${fromCode} or ${toCode}`);
    }

    // Step 1: Fetch the base map from Geoapify
    const baseMapBuffer = await fetchGeoapifyMap(fromAirport, toAirport, style);

    // Step 2: Resize to final dimensions
    const finalImageBuffer = await Sharp(baseMapBuffer)
      .resize(MAP_CONFIG.finalWidth, MAP_CONFIG.finalHeight, {
        fit: 'fill',
        kernel: 'lanczos3'
      })
      .png({ quality: 95, compressionLevel: 6 })
      .toBuffer();

    // FIXED: Calculate map bounds with correct parameters
    const mapBounds = getMapBounds(fromAirport, toAirport, MAP_CONFIG.finalWidth, MAP_CONFIG.finalHeight);

    // UNCOMMENT FOR PIXEL CONVERSION DEBUGGING
    const toAirportCoords = geoToPixel(toAirport.lat, toAirport.lon, mapBounds);
    const fromAirportCoords = geoToPixel(fromAirport.lat, fromAirport.lon, mapBounds);
    console.log(`From airport pixel coords: x=${fromAirportCoords.x}, y=${fromAirportCoords.y}`);
    console.log(`To airport pixel coords: x=${toAirportCoords.x}, y=${toAirportCoords.y}`);

    // Save data to transfer to python
    const pythonData = {
      mapBounds: mapBounds,
      toAirportCoords: toAirportCoords,
      fromAirportCoords: fromAirportCoords,
      imagePath: 'path/to/your/map/image.png' // path to the generated map image
    };  

    // FIXED: Use Vercel Blob storage instead of fs.writeFileSync
    const jsonfilename = `orders/${orderId}.json`;
    const { url: jsonurl } = await put(jsonfilename, JSON.stringify(pythonData), {
      access: "public",
    });

    // Step 3: Upload to Vercel Blob storage
    const imagefilename = `orders/${orderId}.png`;
    const { url } = await put(imagefilename, finalImageBuffer, {
      access: "public",
      contentType: "image/png",
    });

    console.log("✅ JSON data saved to:", jsonurl);
    console.log("✅ Map image saved to:", url);

    return res.status(200).json({ success: true, imageUrl: url, jsonUrl: jsonurl });
  } catch (err) {
    console.error("--- ERROR ---", err);
    return res.status(500).send(`Error generating map: ${err.message}`);
  }
}

// ------------------ Geographical Coordinates to Pixel Coordinates

function getMapBounds(fromAirport, toAirport, mapWidth, mapHeight) {
    // Find centre point coordinates
    const adjustedCenter = handleAntimeridianCenter(fromAirport, toAirport);

    // Get zoom level
    const zoom = calculateOptimalZoom(fromAirport, toAirport);
    
    // Calculate resolution (meters per pixel at this zoom level)
    const resolution = EARTH_CIRCUMFERENCE / Math.pow(2, zoom + 8);
    
    // Calculate the geographical extent
    const metersPerPixelX = resolution * Math.cos(adjustedCenter.lat * Math.PI / 180);
    const metersPerPixelY = resolution;
    
    // Half dimensions in meters
    const halfWidthMeters = (mapWidth / 2) * metersPerPixelX;
    const halfHeightMeters = (mapHeight / 2) * metersPerPixelY;
    
    // Convert center to Web Mercator
    const centerX = adjustedCenter.lon * EARTH_RADIUS * Math.PI / 180;
    const centerY = EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + adjustedCenter.lat * Math.PI / 360));
    
    // Calculate bounds in Web Mercator
    const leftBound = centerX - halfWidthMeters;
    const rightBound = centerX + halfWidthMeters;
    const topBound = centerY + halfHeightMeters;
    const bottomBound = centerY - halfHeightMeters;
    
    return { leftBound, rightBound, topBound, bottomBound, mapWidth, mapHeight };
}

// FIXED: Pixel coordinates function - removed incorrect parameter usage
function geoToPixel(lat, lng, bounds) {
    // Convert target coordinates to Web Mercator
    const targetX = lng * EARTH_RADIUS * Math.PI / 180;
    const targetY = EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
    
    // Convert to pixel coordinates using the bounds
    const pixelX = ((targetX - bounds.leftBound) / (bounds.rightBound - bounds.leftBound)) * bounds.mapWidth;
    const pixelY = ((bounds.topBound - targetY) / (bounds.topBound - bounds.bottomBound)) * bounds.mapHeight;
    
    return { x: Math.round(pixelX), y: Math.round(pixelY) };
}

// ------------------ GEOAPIFY API INTEGRATION ------------------

async function fetchGeoapifyMap(fromAirport, toAirport, styleName) {
  // Calculate appropriate zoom level
  const zoom = calculateOptimalZoom(fromAirport, toAirport);

  // Handle antimeridian crossing for trans-Pacific routes
  const adjustedCenter = handleAntimeridianCenter(fromAirport, toAirport);
  
  // Get style configuration
  const styleConfig = MAP_STYLES[styleName] || MAP_STYLES.vintage;
  
  // Build style customization string
  const styleCustomization = Object.entries(styleConfig.customization)
    .map(([key, value]) => `${key}:${value}`)
    .join('|');

  // Build Geoapify URL
  const url = new URL('https://maps.geoapify.com/v1/staticmap');
  url.searchParams.append('style', styleConfig.style);
  url.searchParams.append('width', MAP_CONFIG.width);
  url.searchParams.append('height', MAP_CONFIG.height);
  url.searchParams.append('center', `lonlat:${adjustedCenter.lon},${adjustedCenter.lat}`);
  url.searchParams.append('zoom', zoom);
  url.searchParams.append('styleCustomization', styleCustomization);
  url.searchParams.append('scaleFactor', MAP_CONFIG.scaleFactor);
  url.searchParams.append('apiKey', GEOAPIFY_API_KEY);

  console.log(`Fetching map from Geoapify: center=${adjustedCenter.lon},${adjustedCenter.lat}, zoom=${zoom}`);

  try {
    const response = await fetch(url.toString());
    
    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`Geoapify API error: ${response.status} ${response.statusText} - ${errorBody}`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    console.log(`Successfully fetched map (${buffer.length} bytes)`);
    
    return buffer;
  } catch (error) {
    console.error('Error fetching map from Geoapify:', error);
    throw new Error(`Failed to fetch map: ${error.message}`);
  }
}

// Calculate optimal zoom level for Geoapify based on distance between airports
function calculateOptimalZoom(fromAirport, toAirport) {
  // Calculate distance between airports
  const from = turf.point([fromAirport.lon, fromAirport.lat]);
  const to = turf.point([toAirport.lon, toAirport.lat]);
  const distance = turf.distance(from, to, { units: 'kilometers' });

  console.log(`Distance between airports: ${distance.toFixed(0)} km`);

  // Zoom level mapping based on distance
  // These values are tuned for 4080x2040 resolution with buffer
  if (distance < 500) return 8;
  if (distance < 1000) return 7;
  if (distance < 2000) return 6;
  if (distance < 3000) return 5.5;
  if (distance < 5000) return 5;
  if (distance < 7000) return 4.5;
  if (distance < 10000) return 4;
  if (distance < 15000) return 3.5;
  return 3; // For intercontinental flights
}

// Handle center point for routes crossing the international date line
function handleAntimeridianCenter(fromAirport, toAirport) {
  let centerLon = (fromAirport.lon + toAirport.lon) / 2;
  let centerLat = (fromAirport.lat + toAirport.lat) / 2;

  // Check if crossing the antimeridian
  if (Math.abs(fromAirport.lon - toAirport.lon) > 180) {
    console.log("Handling trans-Pacific route crossing antimeridian");
    
    // Adjust longitude calculation for shorter path
    if (fromAirport.lon > 0 && toAirport.lon < 0) {
      centerLon = ((fromAirport.lon + (toAirport.lon + 360)) / 2) % 360;
      if (centerLon > 180) centerLon -= 360;
    } else if (fromAirport.lon < 0 && toAirport.lon > 0) {
      centerLon = ((fromAirport.lon + 360 + toAirport.lon) / 2) % 360;
      if (centerLon > 180) centerLon -= 360;
    }
  }

  return { lon: centerLon, lat: centerLat };
}

// ------------------ AIRPORT DATA ------------------

// Airport database - expand as needed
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