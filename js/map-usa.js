// USA map: bbox pre-filter + per-country coverage accumulators.

const CIRCLE_STEPS = 128; // Was 500. Boundary error <=90m even at 300km radius.
const COVERAGE_TOLERANCE = 0.999; // >=99.9% of a state covered counts as complete.

// Define variables
let map;
let mostRecentCircle;
let guesses = JSON.parse(localStorage.getItem("guessesUS")) || [];
let circles = JSON.parse(localStorage.getItem("circlesUS")) || [];
let coveredCountries = JSON.parse(localStorage.getItem("coveredUS")) || [];
let coveredSet = new Set(coveredCountries);
let COUNTRY_DATA;
let coverageReady = false;

// Per-country coverage state, built once after the GeoJSON loads:
// id -> { id, feature, bbox, area, coveredPoly, done }
const countryState = new Map();

const url = "../data/usa-map.geojson";

function countryID(country) {
  return country.id.toUpperCase();
}

function bboxOverlaps(a, b) {
  return !(a[0] > b[2] || a[2] < b[0] || a[1] > b[3] || a[3] < b[1]);
}

// Cache each state's bbox + area once (was recomputed on every guess),
// and seed `done` from the saved covered list.
function buildCountryState() {
  countryState.clear();
  COUNTRY_DATA.forEach((country) => {
    const id = countryID(country);
    countryState.set(id, {
      id,
      feature: country,
      bbox: turf.bbox(country),
      area: turf.area(country),
      coveredPoly: null,
      done: coveredSet.has(id),
    });
  });
}

// Get country GEOJson data
async function fetchData() {
  const response = await fetch(url);
  const data = await response.json();
  COUNTRY_DATA = data.features;
  buildCountryState();
  await rebuildCoverage();
  coverageReady = true;
  countryDisplay(); // Call countryDisplay() after COUNTRY_DATA is assigned
}

// Replay saved guesses so cumulative coverage survives a page reload.
// (The original restarted its union from Null Island, forgetting previous
// guesses.) Yielding between circles keeps the page responsive on load.
async function rebuildCoverage() {
  for (const saved of circles) {
    const radiusKm =
      saved.radiusKm ?? Number(document.getElementById("radius").value);
    applyGuessCoverage(saved.lat, saved.lng, radiusKm);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function applyGuessCoverage(lat, lng, radiusKm) {
  const tCircle = turf.circle([lng, lat], radiusKm, {
    steps: CIRCLE_STEPS,
    units: "kilometers",
  });
  return checkCoverage(tCircle);
}

// Initialize Google Maps
function initMap() {
  // Set initial map center
  map = new google.maps.Map(document.getElementById("map"), {
    center: { lat: 37.82832118183827, lng: -98.57949042881638 },
    zoom: 4.5,
    streetViewControl: false,
    mapTypeControl: false,
    styles: [
      {
        featureType: "all",
        elementType: "labels",
        stylers: [{ visibility: "off" }],
      },
    ],
  });
  // Plot circles from localstorage (legacy saves have no radiusKm: fall back
  // to the currently selected radius, exactly as the original code did).
  circles.forEach((latlng) => {
    plotCircle(latlng.lat, latlng.lng, latlng.radiusKm);
  });
  fetchData(); // Call fetchData() to fetch country data and display it
}

//Function to make a guess
function guess() {
  if (!coverageReady) {
    displayError("Loading map data, try again in a moment.");
    return;
  }
  // Get radius selected
  let rad = document.getElementById("radius").value;
  // Get the city name from the input
  let city = document.getElementById("input").value.toLowerCase();
  // Use the Google Maps Geocoding API to get the city's coordinates
  const geocoder = new google.maps.Geocoder();
  geocoder.geocode(
    { address: city, componentRestrictions: { country: "US" } },
    function (results, status) {
      if (status !== "OK") {
        displayError("Input not vaild location.");
        return;
      }
      const locality = results[0].types.includes("locality");
      const administrative = results[0].types.includes(
        "administrative_area_level_3"
      );
      if (!locality && !administrative) {
        displayError("Guess was not a town or city.");
        return;
      }
      let lat = results[0].geometry.location.lat();
      let lng = results[0].geometry.location.lng();
      let latlng = `${lng}, ${lat}`;
      let guess = results[0].address_components[0].long_name;

      if (guesses.includes(latlng)) {
        displayError("Guess was already made.");
        return;
      }
      guesses.push(latlng);
      circles.push({ lat: lat, lng: lng, radiusKm: Number(rad) });
      localStorage.setItem("guessesUS", JSON.stringify(guesses));
      localStorage.setItem("circlesUS", JSON.stringify(circles));
      document.getElementById("input").classList.remove("error");
      document.querySelector(".error-prompt").textContent = "";
      // Create a circle around the city with a selected radius in KM
      plotCircle(lat, lng, rad);
      // Check coverage (turf circle + per-country overlap test)
      applyGuessCoverage(lat, lng, Number(rad));
      countryDisplay();
    }
  );
  document.getElementById("input").value = "";
}

// Function to plot circle on the map
function plotCircle(lat, lng, radiusKm) {
  // Check if theres a most recent circle
  if (mostRecentCircle) {
    // Change the colour of the most recent circle to orange
    mostRecentCircle.setOptions({
      strokeColor: "black", // Stroke colour
      fillColor: "#ffff", // Fill colour
    });
  }

  let rad = radiusKm ?? document.getElementById("radius").value;
  // Create circle and store as most recent
  mostRecentCircle = new google.maps.Circle({
    center: { lat, lng },
    radius: rad * 1000,
    map,
    strokeColor: "black", // Most recent guess stroke colour
    strokeOpacity: 0.8,
    strokeWeight: 2,
    fillColor: "#682ae9", // Most recent guess fill colour
    fillOpacity: 0.5,
  });
}

function displayError(message) {
  document.querySelector(".error-prompt").classList.add("shake");
  document.querySelector(".error-prompt").textContent = message;
  setTimeout(() => {
    document.getElementById("input").classList.remove("error");
    document.querySelector(".error-prompt").classList.remove("shake");
  }, 500);
}

function countryDisplay() {
  if (!COUNTRY_DATA) return;
  const remainingCountries = COUNTRY_DATA.map(countryID).filter(
    (id) => !coveredSet.has(id)
  );
  localStorage.setItem("remainingUS", JSON.stringify(remainingCountries));

  document.querySelector(".countries-uncomplete").innerHTML =
    remainingCountries.join(", ");

  document.querySelector(".countries-complete").innerHTML =
    coveredCountries.join(", ");
}

// Function to check if guess covers whole country.
// Only states whose bbox overlaps the new circle can change state, and
// each keeps its own small accumulator instead of one growing global union.
function checkCoverage(tCircle) {
  if (!countryState.size) return [];
  // Make the guess circle a turf polygon
  const circlePoly = turf.polygon(tCircle.geometry.coordinates);
  const circleBbox = turf.bbox(circlePoly);
  const newlyCovered = [];

  countryState.forEach((state) => {
    if (state.done) return;
    if (!bboxOverlaps(circleBbox, state.bbox)) return; // Suggestion 1

    const piece = turf.intersect(state.feature, circlePoly);
    if (piece == null) return;
    state.coveredPoly = state.coveredPoly
      ? turf.union(state.coveredPoly, piece)
      : piece;

    if (turf.area(state.coveredPoly) / state.area < COVERAGE_TOLERANCE) return;
    state.done = true;
    if (!coveredSet.has(state.id)) {
      coveredSet.add(state.id);
      coveredCountries.push(state.id);
      newlyCovered.push(state.id);
    }
  });

  if (newlyCovered.length) {
    localStorage.setItem("coveredUS", JSON.stringify(coveredCountries));
  }
  return newlyCovered;
}

//Function to reload the page/reset
function reset() {
  localStorage.removeItem("circlesUS");
  localStorage.removeItem("guessesUS");
  localStorage.removeItem("remainingUS");
  localStorage.removeItem("coveredUS");

  location.reload();
}

//EventListener for enter key
document.getElementById("input").addEventListener("keypress", function (event) {
  if (event.key === "Enter") {
    guess();
  }
});
