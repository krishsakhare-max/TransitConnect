import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, "..");

const CURATED_LANDMARKS = {
  ahmedabad: [
    // Stadiums & Sports
    { name: "Narendra Modi Stadium (Motera)", category: "Stadium", lat: 23.0917, lng: 72.5975 },
    {
      name: "Sardar Vallabhbhai Patel Stadium (Navrangpura)",
      category: "Stadium",
      lat: 23.0402,
      lng: 72.5625,
    },
    { name: "EKA Arena by TransStadia", category: "Stadium", lat: 23.0056, lng: 72.6012 },
    { name: "Gujarat University Sports Complex", category: "Stadium", lat: 23.0385, lng: 72.5441 },
    // Malls & Shopping
    { name: "Nexus Ahmedabad One Mall (AlphaOne)", category: "Mall", lat: 23.0401, lng: 72.5316 },
    { name: "Palladium Mall Ahmedabad", category: "Mall", lat: 23.0458, lng: 72.5174 },
    { name: "Himalaya Mall", category: "Mall", lat: 23.0496, lng: 72.5301 },
    { name: "Gulmohar Park Mall", category: "Mall", lat: 23.0282, lng: 72.5071 },
    { name: "Iscon Mega Mall", category: "Mall", lat: 23.0273, lng: 72.5067 },
    { name: "Acropolis Mall", category: "Mall", lat: 23.0492, lng: 72.5169 },
    { name: "CG Square Mall", category: "Mall", lat: 23.0315, lng: 72.5567 },
    { name: "Shree Balaji Agora Mall", category: "Mall", lat: 23.1127, lng: 72.6203 },
    { name: "Pavilion Mall", category: "Mall", lat: 23.0342, lng: 72.5612 },
    { name: "Law Garden Night Market", category: "Market", lat: 23.0265, lng: 72.5596 },
    { name: "Manek Chowk", category: "Market", lat: 23.0235, lng: 72.5892 },
    // Colleges & Universities
    { name: "IIM Ahmedabad (IIMA)", category: "College / University", lat: 23.0329, lng: 72.5326 },
    { name: "Gujarat University", category: "College / University", lat: 23.0375, lng: 72.5467 },
    {
      name: "LD College of Engineering",
      category: "College / University",
      lat: 23.0338,
      lng: 72.5464,
    },
    { name: "CEPT University", category: "College / University", lat: 23.0384, lng: 72.5495 },
    {
      name: "NID (National Institute of Design)",
      category: "College / University",
      lat: 23.0123,
      lng: 72.5695,
    },
    { name: "Nirma University", category: "College / University", lat: 23.1285, lng: 72.5441 },
    { name: "Ahmedabad University", category: "College / University", lat: 23.0372, lng: 72.5535 },
    { name: "St. Xavier's College", category: "College / University", lat: 23.0342, lng: 72.5542 },
    {
      name: "HL College of Commerce",
      category: "College / University",
      lat: 23.0355,
      lng: 72.5558,
    },
    { name: "LJ University", category: "College / University", lat: 22.9906, lng: 72.4877 },
    { name: "DAIICT Gandhinagar", category: "College / University", lat: 23.1885, lng: 72.6289 },
    {
      name: "GNLU (Gujarat National Law University)",
      category: "College / University",
      lat: 23.1563,
      lng: 72.6601,
    },
    { name: "PDPU / PDEU", category: "College / University", lat: 23.1561, lng: 72.6656 },
    { name: "Silver Oak University", category: "College / University", lat: 23.0902, lng: 72.5343 },
    // Schools
    { name: "DPS Bopal (Delhi Public School)", category: "School", lat: 23.0156, lng: 72.4631 },
    { name: "Udgam School for Children", category: "School", lat: 23.0528, lng: 72.5171 },
    { name: "Zydus School for Excellence", category: "School", lat: 23.0195, lng: 72.4956 },
    { name: "St. Kabir School", category: "School", lat: 23.0558, lng: 72.5541 },
    { name: "Maharaja Agrasen Vidyalaya", category: "School", lat: 23.0472, lng: 72.5381 },
    { name: "Nirman High School", category: "School", lat: 23.0365, lng: 72.5236 },
    // Hospitals
    { name: "Civil Hospital Asarwa", category: "Hospital", lat: 23.0522, lng: 72.6029 },
    {
      name: "SVP Hospital (Sardar Vallabhbhai Patel)",
      category: "Hospital",
      lat: 23.0209,
      lng: 72.5736,
    },
    { name: "Sola Civil Hospital", category: "Hospital", lat: 23.0686, lng: 72.5226 },
    { name: "Zydus Hospital (SG Highway)", category: "Hospital", lat: 23.0588, lng: 72.5123 },
    { name: "Apollo Hospital Bhat", category: "Hospital", lat: 23.1095, lng: 72.6258 },
    { name: "CIMS Hospital (Marengo CIMS)", category: "Hospital", lat: 23.0736, lng: 72.5096 },
    { name: "KD Hospital (Vaishnodevi)", category: "Hospital", lat: 23.1338, lng: 72.5419 },
    { name: "Sterling Hospital Memnagar", category: "Hospital", lat: 23.0496, lng: 72.5349 },
    { name: "SAL Hospital", category: "Hospital", lat: 23.0485, lng: 72.5269 },
    { name: "UN Mehta Heart Hospital", category: "Hospital", lat: 23.0531, lng: 72.6039 },
    { name: "LG Hospital Maninagar", category: "Hospital", lat: 22.9996, lng: 72.6036 },
    { name: "VS Hospital", category: "Hospital", lat: 23.0207, lng: 72.5731 },
    { name: "Shalby Hospital SG Highway", category: "Hospital", lat: 23.0191, lng: 72.5076 },
    // Police Stations
    { name: "Navrangpura Police Station", category: "Police Station", lat: 23.0385, lng: 72.5612 },
    { name: "Satellite Police Station", category: "Police Station", lat: 23.0246, lng: 72.5236 },
    { name: "Vastrapur Police Station", category: "Police Station", lat: 23.0359, lng: 72.5293 },
    { name: "Ellisbridge Police Station", category: "Police Station", lat: 23.0221, lng: 72.5698 },
    { name: "Maninagar Police Station", category: "Police Station", lat: 22.9978, lng: 72.6042 },
    { name: "Bopal Police Station", category: "Police Station", lat: 23.0329, lng: 72.4675 },
    {
      name: "Sola High Court Police Station",
      category: "Police Station",
      lat: 23.0762,
      lng: 72.5256,
    },
    {
      name: "Ahmedabad Police Commissionerate (Shahibaug)",
      category: "Police Station",
      lat: 23.0512,
      lng: 72.5876,
    },
    // Places of Worship
    { name: "ISKCON Temple SG Highway", category: "Place of Worship", lat: 23.0268, lng: 72.5074 },
    { name: "Sidi Saiyyed Mosque", category: "Place of Worship", lat: 23.0271, lng: 72.5812 },
    { name: "Jama Masjid Ahmedabad", category: "Place of Worship", lat: 23.0242, lng: 72.5872 },
    { name: "Bhadra Kali Temple", category: "Place of Worship", lat: 23.0244, lng: 72.5809 },
    { name: "Hutheesing Jain Temple", category: "Place of Worship", lat: 23.0402, lng: 72.5896 },
    {
      name: "Camp Hanuman Temple (Shahibaug)",
      category: "Place of Worship",
      lat: 23.0568,
      lng: 72.6062,
    },
    {
      name: "Swaminarayan Temple Kalupur",
      category: "Place of Worship",
      lat: 23.0297,
      lng: 72.5924,
    },
    {
      name: "BAPS Swaminarayan Mandir Shahibaug",
      category: "Place of Worship",
      lat: 23.0518,
      lng: 72.5861,
    },
    {
      name: "Vaishnodevi Temple SG Highway",
      category: "Place of Worship",
      lat: 23.1322,
      lng: 72.5435,
    },
    {
      name: "Akshardham Temple Gandhinagar",
      category: "Place of Worship",
      lat: 23.2292,
      lng: 72.6744,
    },
    { name: "Sarkhej Roza", category: "Place of Worship", lat: 22.9819, lng: 72.5036 },
    // Tourist Spots & Parks
    {
      name: "Sabarmati Ashram (Gandhi Ashram)",
      category: "Tourist Spot",
      lat: 23.0607,
      lng: 72.5805,
    },
    {
      name: "Sabarmati Riverfront Flower Park",
      category: "Tourist Spot",
      lat: 23.0191,
      lng: 72.5762,
    },
    { name: "Atal Pedestrian Bridge", category: "Tourist Spot", lat: 23.0193, lng: 72.5767 },
    { name: "Kankaria Lake & Zoo", category: "Tourist Spot", lat: 23.0063, lng: 72.6015 },
    { name: "Science City Ahmedabad", category: "Tourist Spot", lat: 23.0801, lng: 72.4956 },
    {
      name: "Adalaj Stepwell (Adalaj ni Vav)",
      category: "Tourist Spot",
      lat: 23.1667,
      lng: 72.5801,
    },
    { name: "Dada Harir Stepwell", category: "Tourist Spot", lat: 23.0485, lng: 72.6132 },
    { name: "Vastrapur Lake", category: "Tourist Spot", lat: 23.0389, lng: 72.5293 },
    { name: "Parimal Garden", category: "Park", lat: 23.0218, lng: 72.5594 },
    { name: "Victoria Garden", category: "Park", lat: 23.0221, lng: 72.5792 },
    { name: "Calico Museum of Textiles", category: "Tourist Spot", lat: 23.0546, lng: 72.5899 },
    { name: "Auto World Vintage Car Museum", category: "Tourist Spot", lat: 23.0631, lng: 72.6901 },
    // Major Buildings & Civic Hubs
    { name: "Gujarat High Court (Sola)", category: "Major Building", lat: 23.0765, lng: 72.5245 },
    {
      name: "ISRO Space Applications Centre (SAC)",
      category: "Major Building",
      lat: 23.0235,
      lng: 72.5172,
    },
    { name: "GIFT City", category: "Major Building", lat: 23.1618, lng: 72.6844 },
    {
      name: "Sardar Vallabhbhai Patel International Airport",
      category: "Major Building",
      lat: 23.0734,
      lng: 72.6266,
    },
    {
      name: "Ahmedabad Junction Railway Station (Kalupur)",
      category: "Major Building",
      lat: 23.0268,
      lng: 72.6012,
    },
    { name: "Sabarmati Railway Station", category: "Major Building", lat: 23.0769, lng: 72.5872 },
    {
      name: "Geeta Mandir Central Bus Stand",
      category: "Major Building",
      lat: 23.0128,
      lng: 72.5912,
    },
    {
      name: "AMC Head Office (Sardar Patel Bhavan)",
      category: "Major Building",
      lat: 23.0195,
      lng: 72.5831,
    },
    { name: "Tagore Memorial Hall", category: "Major Building", lat: 23.0145, lng: 72.5698 },
    { name: "Town Hall Ellisbridge", category: "Major Building", lat: 23.0252, lng: 72.5709 },
    // Circles & Major Cross Roads
    { name: "Pakwan Cross Road", category: "Circle / Junction", lat: 23.0389, lng: 72.5112 },
    { name: "Iscon Cross Road", category: "Circle / Junction", lat: 23.0277, lng: 72.5074 },
    { name: "Shivranjani Cross Road", category: "Circle / Junction", lat: 23.0241, lng: 72.5318 },
    { name: "Nehrunagar Circle", category: "Circle / Junction", lat: 23.0222, lng: 72.5406 },
    { name: "Shyamal Cross Road", category: "Circle / Junction", lat: 23.0141, lng: 72.5295 },
    {
      name: "Prahlad Nagar Garden / Circle",
      category: "Circle / Junction",
      lat: 23.0119,
      lng: 72.5111,
    },
    { name: "Anjali Cross Road", category: "Circle / Junction", lat: 23.0085, lng: 72.5566 },
    { name: "Paldi Cross Road", category: "Circle / Junction", lat: 23.0125, lng: 72.5624 },
    {
      name: "Income Tax Circle (Ashram Road)",
      category: "Circle / Junction",
      lat: 23.0398,
      lng: 72.5694,
    },
    { name: "Vijay Cross Road", category: "Circle / Junction", lat: 23.0419, lng: 72.5491 },
    { name: "Helmet Cross Road", category: "Circle / Junction", lat: 23.0445, lng: 72.5396 },
    { name: "Subhash Bridge Circle", category: "Circle / Junction", lat: 23.0638, lng: 72.5819 },
    { name: "RTO Circle Ranip", category: "Circle / Junction", lat: 23.0685, lng: 72.5742 },
    { name: "Visat Circle", category: "Circle / Junction", lat: 23.0992, lng: 72.5872 },
    { name: "Tapovan Circle", category: "Circle / Junction", lat: 23.1128, lng: 72.6075 },
    { name: "Vaishnodevi Circle", category: "Circle / Junction", lat: 23.1332, lng: 72.5411 },
    { name: "Sola Cross Road", category: "Circle / Junction", lat: 23.0632, lng: 72.5278 },
    { name: "Gota Cross Road", category: "Circle / Junction", lat: 23.1005, lng: 72.5398 },
    { name: "Zundal Circle", category: "Circle / Junction", lat: 23.1288, lng: 72.5725 },
    { name: "Sanand Circle (Sarkhej)", category: "Circle / Junction", lat: 22.9912, lng: 72.4956 },
    { name: "Ujala Circle", category: "Circle / Junction", lat: 22.9772, lng: 72.4926 },
    { name: "C.T.M. Cross Road", category: "Circle / Junction", lat: 22.9942, lng: 72.6331 },
    { name: "Soni ni Chali Cross Road", category: "Circle / Junction", lat: 23.0159, lng: 72.6392 },
    { name: "Naroda Patiya", category: "Circle / Junction", lat: 23.0688, lng: 72.6415 },
    // Small Areas & Neighborhoods
    { name: "Sindhu Bhavan Road (SBR)", category: "Area", lat: 23.0419, lng: 72.5021 },
    { name: "South Bopal (SOBO)", category: "Area", lat: 23.0185, lng: 72.4682 },
    { name: "Ambli Bopal", category: "Area", lat: 23.0285, lng: 72.4875 },
    { name: "Shela", category: "Area", lat: 23.0055, lng: 72.4565 },
    { name: "Bodakdev", category: "Area", lat: 23.0385, lng: 72.5115 },
    { name: "Thaltej", category: "Area", lat: 23.0505, lng: 72.5015 },
    { name: "Science City Road", category: "Area", lat: 23.0735, lng: 72.5055 },
    { name: "Jagatpur", category: "Area", lat: 23.1085, lng: 72.5515 },
    { name: "Tragad", category: "Area", lat: 23.1185, lng: 72.5595 },
    { name: "Chandlodiya", category: "Area", lat: 23.0765, lng: 72.5515 },
    { name: "Ghatlodiya", category: "Area", lat: 23.0645, lng: 72.5435 },
    { name: "Naranpura", category: "Area", lat: 23.0535, lng: 72.5575 },
    { name: "Usmanpura", category: "Area", lat: 23.0435, lng: 72.5675 },
    { name: "Ambawadi", category: "Area", lat: 23.0225, lng: 72.5465 },
    { name: "Jivraj Park", category: "Area", lat: 23.0035, lng: 72.5345 },
    { name: "Vejalpur", category: "Area", lat: 23.0015, lng: 72.5215 },
    { name: "Juhapura", category: "Area", lat: 22.9965, lng: 72.5215 },
    { name: "Makarba", category: "Area", lat: 22.9985, lng: 72.5045 },
    { name: "Nikol", category: "Area", lat: 23.0485, lng: 72.6625 },
    { name: "Nava Naroda", category: "Area", lat: 23.0655, lng: 72.6715 },
    { name: "Krishnanagar", category: "Area", lat: 23.0555, lng: 72.6425 },
    { name: "Bapunagar", category: "Area", lat: 23.0385, lng: 72.6315 },
    { name: "Odhav", category: "Area", lat: 23.0215, lng: 72.6685 },
    { name: "Vastral", category: "Area", lat: 23.0045, lng: 72.6615 },
    { name: "Khokhra", category: "Area", lat: 23.0045, lng: 72.6165 },
    { name: "Isanpur", category: "Area", lat: 22.9775, lng: 72.5965 },
    { name: "Ghodasar", category: "Area", lat: 22.9795, lng: 72.6115 },
    { name: "Narol", category: "Area", lat: 22.9615, lng: 72.5915 },
  ],
  bangalore: [
    // Stadiums
    { name: "M. Chinnaswamy Stadium", category: "Stadium", lat: 12.9788, lng: 77.5996 },
    { name: "Sree Kanteerava Stadium", category: "Stadium", lat: 12.9698, lng: 77.5936 },
    { name: "Bangalore Football Stadium", category: "Stadium", lat: 12.9685, lng: 77.6075 },
    // Malls
    { name: "Orion Mall (Rajajinagar)", category: "Mall", lat: 13.0111, lng: 77.5549 },
    { name: "Phoenix Marketcity (Whitefield)", category: "Mall", lat: 12.9968, lng: 77.6968 },
    { name: "UB City", category: "Mall", lat: 12.9716, lng: 77.5961 },
    { name: "Mantri Square Mall", category: "Mall", lat: 12.9916, lng: 77.5711 },
    { name: "Forum Mall (Nexus Koramangala)", category: "Mall", lat: 12.9345, lng: 77.6112 },
    { name: "Garuda Mall", category: "Mall", lat: 12.9702, lng: 77.6097 },
    { name: "VR Bengaluru", category: "Mall", lat: 12.9961, lng: 77.6952 },
    { name: "Lulu Mall Bengaluru", category: "Mall", lat: 12.9815, lng: 77.5625 },
    { name: "Mall of Asia (Hebbal)", category: "Mall", lat: 13.0585, lng: 77.5935 },
    // Colleges & Tech Parks
    {
      name: "IISc Bangalore (Indian Institute of Science)",
      category: "College / University",
      lat: 13.0219,
      lng: 77.5671,
    },
    { name: "IIM Bangalore (IIMB)", category: "College / University", lat: 12.8955, lng: 77.6022 },
    { name: "Christ University", category: "College / University", lat: 12.9344, lng: 77.6062 },
    {
      name: "RV College of Engineering",
      category: "College / University",
      lat: 12.9237,
      lng: 77.4987,
    },
    { name: "PES University", category: "College / University", lat: 12.9345, lng: 77.5345 },
    {
      name: "MS Ramaiah Institute of Technology",
      category: "College / University",
      lat: 13.0306,
      lng: 77.5649,
    },
    {
      name: "BMS College of Engineering",
      category: "College / University",
      lat: 12.941,
      lng: 77.5655,
    },
    { name: "Manyata Tech Park", category: "Major Building", lat: 13.0458, lng: 77.6203 },
    { name: "Bagmane Tech Park", category: "Major Building", lat: 12.9806, lng: 77.6619 },
    { name: "Ecospace Business Park", category: "Major Building", lat: 12.9278, lng: 77.6812 },
    {
      name: "ITPL (International Tech Park)",
      category: "Major Building",
      lat: 12.9852,
      lng: 77.7365,
    },
    // Hospitals
    { name: "Manipal Hospital Old Airport Road", category: "Hospital", lat: 12.9585, lng: 77.6488 },
    { name: "NIMHANS Hospital", category: "Hospital", lat: 12.9408, lng: 77.5968 },
    { name: "Victoria Hospital", category: "Hospital", lat: 12.9634, lng: 77.5739 },
    {
      name: "St. John's Medical College Hospital",
      category: "Hospital",
      lat: 12.9296,
      lng: 77.6205,
    },
    { name: "Apollo Hospital Bannerghatta", category: "Hospital", lat: 12.8962, lng: 77.5985 },
    {
      name: "Narayana Health City (Bommasandra)",
      category: "Hospital",
      lat: 12.8091,
      lng: 77.6949,
    },
    { name: "Fortis Hospital Bannerghatta", category: "Hospital", lat: 12.8951, lng: 77.5989 },
    // Tourist Spots, Worship & Civic
    { name: "Lalbagh Botanical Garden", category: "Tourist Spot", lat: 12.9507, lng: 77.5848 },
    { name: "Cubbon Park", category: "Park", lat: 12.9763, lng: 77.5929 },
    { name: "Bangalore Palace", category: "Tourist Spot", lat: 12.9988, lng: 77.5921 },
    { name: "Vidhana Soudha", category: "Major Building", lat: 12.9797, lng: 77.5907 },
    { name: "ISKCON Temple Rajajinagar", category: "Place of Worship", lat: 13.0098, lng: 77.5511 },
    {
      name: "Bull Temple (Dodda Basavana Gudi)",
      category: "Place of Worship",
      lat: 12.9419,
      lng: 77.5681,
    },
    { name: "Bannerghatta Biological Park", category: "Tourist Spot", lat: 12.8009, lng: 77.5777 },
    {
      name: "Kempegowda International Airport (BLR)",
      category: "Major Building",
      lat: 13.1986,
      lng: 77.7066,
    },
    { name: "Silk Board Junction", category: "Circle / Junction", lat: 12.9177, lng: 77.6238 },
    { name: "KR Puram Hanging Bridge", category: "Circle / Junction", lat: 13.0012, lng: 77.6806 },
    { name: "Tin Factory Junction", category: "Circle / Junction", lat: 12.9965, lng: 77.6695 },
    { name: "Marathahalli Bridge", category: "Circle / Junction", lat: 12.9569, lng: 77.7011 },
    {
      name: "Sony World Junction Koramangala",
      category: "Circle / Junction",
      lat: 12.9362,
      lng: 77.6269,
    },
    { name: "Mekhri Circle", category: "Circle / Junction", lat: 13.0125, lng: 77.5835 },
    { name: "Anand Rao Circle", category: "Circle / Junction", lat: 12.9802, lng: 77.5762 },
    { name: "Richmond Circle", category: "Circle / Junction", lat: 12.9642, lng: 77.5968 },
  ],
};

const CITIES = [
  {
    id: "ahmedabad",
    bbox: "22.93,72.46,23.15,72.82",
    outputFile: join(rootDir, "client", "public", "data", "ahmedabad-pois.json"),
  },
  {
    id: "bangalore",
    bbox: "12.82,77.44,13.22,77.79",
    outputFile: join(rootDir, "client", "public", "data", "bangalore-pois.json"),
  },
];

function classifyPoi(tags = {}) {
  if (tags.shop === "mall" || tags.shop === "department_store") return "Mall";
  if (tags.leisure === "stadium" || tags.leisure === "sports_centre") return "Stadium";
  if (tags.amenity === "university" || tags.amenity === "college") return "College / University";
  if (tags.amenity === "school") return "School";
  if (tags.amenity === "hospital" || tags.amenity === "clinic") return "Hospital";
  if (tags.amenity === "police") return "Police Station";
  if (tags.amenity === "place_of_worship") return "Place of Worship";
  if (tags.tourism || tags.historic) return "Tourist Spot";
  if (tags.leisure === "park" || tags.leisure === "garden") return "Park";
  if (tags.place === "suburb" || tags.place === "neighbourhood" || tags.place === "quarter") {
    return "Area";
  }
  if (tags.junction === "roundabout" || /circle|chowk|char rasta|cross/i.test(tags.name || "")) {
    return "Circle / Junction";
  }
  if (
    tags.amenity === "townhall" ||
    tags.amenity === "courthouse" ||
    tags.office === "government" ||
    tags.building === "civic" ||
    tags.building === "public" ||
    tags.railway === "station"
  ) {
    return "Major Building";
  }
  return "Landmark";
}

const OVERPASS_ENDPOINTS = [
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

async function fetchCityPois(city) {
  const query = `
[out:json][timeout:60];
(
  node["shop"~"^(mall|department_store|supermarket)$"]["name"](${city.bbox});
  way["shop"~"^(mall|department_store|supermarket)$"]["name"](${city.bbox});
  node["leisure"~"^(stadium|sports_centre|park|garden)$"]["name"](${city.bbox});
  way["leisure"~"^(stadium|sports_centre|park|garden)$"]["name"](${city.bbox});
  node["amenity"~"^(school|college|university|hospital|clinic|police|place_of_worship|townhall|courthouse|cinema|library|marketplace|bank|post_office)$"]["name"](${city.bbox});
  way["amenity"~"^(school|college|university|hospital|clinic|police|place_of_worship|townhall|courthouse|cinema|library|marketplace|bank|post_office)$"]["name"](${city.bbox});
  node["tourism"~"^(attraction|museum|monument|viewpoint|theme_park|zoo|gallery|hotel)$"]["name"](${city.bbox});
  way["tourism"~"^(attraction|museum|monument|viewpoint|theme_park|zoo|gallery|hotel)$"]["name"](${city.bbox});
  node["historic"]["name"](${city.bbox});
  node["building"~"^(commercial|public|civic|university|hospital|stadium|train_station)$"]["name"](${city.bbox});
  way["building"~"^(commercial|public|civic|university|hospital|stadium|train_station)$"]["name"](${city.bbox});
  node["office"~"^(government|company|it)$"]["name"](${city.bbox});
  node["railway"~"^(station|halt)$"]["name"](${city.bbox});
  node["place"~"^(suburb|neighbourhood|quarter|locality|village|town)$"]["name"](${city.bbox});
  node["highway"="traffic_signals"]["name"](${city.bbox});
  way["junction"="roundabout"]["name"](${city.bbox});
);
out center qt;
`;

  console.info(`Fetching POIs for ${city.id}...`);
  let elements = [];

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": "TransitConnect/1.0",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(65000),
      });
      if (!response.ok) continue;
      const data = await response.json();
      if (Array.isArray(data?.elements) && data.elements.length > 0) {
        elements = data.elements;
        break;
      }
    } catch {
      // Try next mirror
    }
  }

  const seen = new Set();
  const pois = [];

  // Curated iconic landmarks first so they always take precedence
  for (const item of CURATED_LANDMARKS[city.id] ?? []) {
    const key = item.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    pois.push(item);
  }

  for (const el of elements) {
    const tags = el.tags ?? {};
    const name = String(tags.name || "").trim();
    if (!name || name.length < 2) continue;

    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    pois.push({
      name,
      category: classifyPoi(tags),
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5)),
    });
  }

  pois.sort((a, b) => a.name.localeCompare(b.name));

  await mkdir(dirname(city.outputFile), { recursive: true });
  await writeFile(
    city.outputFile,
    JSON.stringify({ cityId: city.id, count: pois.length, pois }),
    "utf8",
  );
  const st = await stat(city.outputFile);
  console.info(
    `Generated ${city.outputFile} (${(st.size / 1024).toFixed(1)} KB): ${pois.length} POIs`,
  );
}

for (const city of CITIES) {
  await fetchCityPois(city);
}
