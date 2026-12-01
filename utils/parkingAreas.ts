/**
 * Fixed area list for parking listings in Hyderabad and Secunderabad.
 * Source: GHMC ward/circle list and the public neighbourhood list (Wikipedia). Names are the spellings owners and renters use.
 * Cities not listed here keep the free-text area field.
 */
const HYDERABAD_AREAS = [
  // Old City & Central
  'Abids',
  'Adikmet',
  'Ahmed Nagar',
  'Akbarbagh',
  'Amberpet',
  'Ameerpet',
  'Asif Nagar',
  'Attapur',
  'Azampura',
  'Badangpet',
  'Bagh Amberpet',
  'Bahadurpura',
  'Balapur',
  'Banjara Hills',
  'Barkas',
  'Barkatpura',
  'Basheerbagh',
  'Begum Bazar',
  'Begumpet',
  'Bholakpur',
  'Borabanda',
  'Chaderghat',
  'Chandrayangutta',
  'Charminar',
  'Chawni',
  'Chikkadpally',
  'Chintal',
  'Chilkalguda',
  'Dabeerpura',
  'Domalguda',
  'Doodh Bowli',
  'Erragadda',
  'Falaknuma',
  'Film Nagar',
  'Gandhi Nagar',
  'Ghansi Bazar',
  'Goshamahal',
  'Golconda',
  'Golnaka',
  'Gudimalkapur',
  'Gunfoundry',
  'Himayatnagar',
  'Hyderguda',
  'Jambagh',
  'Jahanuma',
  'Jangammet',
  'Jubilee Hills',
  'Kachiguda',
  'Kanchanbagh',
  'Karwan',
  'Khairatabad',
  'Kishanbagh',
  'Koti',
  'Langar Houz',
  'Lalithabagh',
  'Mallepally',
  'Malakpet',
  'Mangalhat',
  'Mehdipatnam',
  'Moghalpura',
  'Moosarambagh',
  'Musheerabad',
  'Nallakunta',
  'Nampally',
  'Narayanguda',
  'Nawab Saheb Kunta',
  'Panjagutta',
  'Pathergatti',
  'Puranapul',
  'Ramnagar',
  'Rajendra Nagar',
  'Red Hills',
  'Rein Bazar',
  'Riyasat Nagar',
  'Saidabad',
  'Saifabad',
  'Santosh Nagar',
  'Shaikpet',
  'Shalibanda',
  'Shastripuram',
  'Somajiguda',
  'Sultan Bazar',
  'Suleman Nagar',
  'Talab Chanchalam',
  'Tilaknagar',
  'Tolichowki',
  'Uppuguda',
  'Yakutpura',
  'Yousufguda',
  'Ziaguda',
  // Central & East
  'Champapet',
  'Chaitanyapuri',
  'Dilsukhnagar',
  'Gaddiannaram',
  'Habsiguda',
  'Hastinapuram',
  'Hayathnagar',
  'Kothapet',
  'L B Nagar',
  'Lingojiguda',
  'Mailardevpally',
  'Mansoorabad',
  'Meerpet',
  'Mettuguda',
  'Nacharam',
  'Nagole',
  'Ramanthapur',
  'Saroornagar',
  'Tarnaka',
  'Uppal',
  'Vanasthalipuram',
  'Bairamalguda',
  'Boduppal',
  'Ghatkesar',
  'Peerzadiguda',
  'Medipally',
  'Keesara',
  'Rampally',
  'Sainikpuri',
  // West & Financial District
  'Allwyn Colony',
  'Balanagar',
  'Bachupally',
  'Bharathi Nagar',
  'Chanda Nagar',
  'Chandanagar',
  'Financial District',
  'Fateh Nagar',
  'Gachibowli',
  'Gowlidoddi',
  'HITEC City',
  'Hafeezpet',
  'Hydernagar',
  'Kondapur',
  'Kothaguda',
  'Kokapet',
  'KPHB Colony',
  'Kukatpally',
  'Madhapur',
  'Manikonda',
  'Miyapur',
  'Moosapet',
  'Nanakramguda',
  'Narsingi',
  'Nizampet',
  'Pragathi Nagar',
  'Puppalguda',
  'Raidurg',
  'Ramachandrapuram',
  'Serilingampally',
  'SR Nagar',
  'Sanath Nagar',
  'Srinagar Colony',
  'Tellapur',
  'Vengal Rao Nagar',
  'Venkateshwara Colony',
  'Vivekananda Nagar Colony',
  'Lingampally',
  // North, Outer & Airport side
  'Alwal',
  'Bowenpally',
  'Gajularamaram',
  'Jagadgirigutta',
  'Jeedimetla',
  'Kompally',
  'Malkajgiri',
  'Moula Ali',
  'Neredmet',
  'Quthbullapur',
  'Suraram',
  'Trimulgherry',
  'Gandipet',
  'Kismatpur',
  'Rajendranagar',
  'Shamshabad',
];

const SECUNDERABAD_AREAS = [
  'Secunderabad',
  'Secunderabad Cantonment',
  'Addagutta',
  'Alwal',
  'Bansilalpet',
  'Begumpet',
  'Bowenpally',
  'Chilkalguda',
  'Kavadiguda',
  'Kalasiguda',
  'Karkhana',
  'Lalapet',
  'Malkajgiri',
  'Marredpally',
  'MG Road',
  'Minister Road',
  'Monda Market',
  'Moula Ali',
  'Mylargadda',
  'Namalagundu',
  'Neredmet',
  'Padmarao Nagar',
  'Pan Bazar',
  'Paradise Circle',
  'Parsigutta',
  'Patny',
  'Ramgopalpet',
  'Rani Gunj',
  'RP Road',
  'Sainikpuri',
  'Sikh Village',
  'Sindhi Colony',
  'Sitaphalmandi',
  'Tarnaka',
  'Trimulgherry',
  'Tukaramgate',
  'Vikrampuri',
  'Warsiguda',
  'Vinayak Nagar',
  'Gautham Nagar',
  'Safilguda',
  'Yapral',
  'Ammuguda',
  'Anandbagh',
  'Kakatiya Nagar',
  'East Anand Bagh',
  'Mettuguda',
  'Musheerabad',
];

const PARKING_AREAS: Record<string, string[]> = {
  Hyderabad: HYDERABAD_AREAS,
  Secunderabad: SECUNDERABAD_AREAS,
};

/** Areas for a city name (case-insensitive), sorted A to Z. Empty when the city has no fixed list. */
/** Cities we serve right now. Listings and search are limited to these. */
export const PARKING_SERVICE_CITIES = ['Hyderabad', 'Secunderabad'];

// Nominatim returns Greater Hyderabad's outer districts for areas like Rampally, Ghatkesar, Shamshabad and Kompally.
const HYDERABAD_METRO_VARIANTS = [
  'Hyderabad',
  'Greater Hyderabad',
  'Medchal–Malkajgiri',
  'Medchal-Malkajgiri',
  'Medchal Malkajgiri',
  'Medchal',
  'Rangareddy',
  'Ranga Reddy',
];

const HYDERABAD_METRO_ALIASES = new Set(
  HYDERABAD_METRO_VARIANTS.map(v =>
    v
      .toLowerCase()
      .replace(/[\u2010-\u2015]/g, '-')
      .replace(/\s+/g, ' ')
  )
);

/** All stored city spellings accepted for search (covers existing listings saved under Greater Hyderabad districts). */
export const PARKING_SERVICE_CITY_VALUES = [
  ...new Set([...PARKING_SERVICE_CITIES, ...HYDERABAD_METRO_VARIANTS]),
];

/** Stored city spellings that match a canonical service city. */
export function serviceCityDbValues(city: string): string[] {
  const canonical = serviceCityFor(city);
  if (!canonical) return [];
  return canonical === 'Hyderabad' ? HYDERABAD_METRO_VARIANTS : [canonical];
}

/** Canonical service-city name for a typed or reverse-geocoded city, or undefined when we don't serve it. */
export function serviceCityFor(city: string): string | undefined {
  const norm = city
    .trim()
    .toLowerCase()
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ');
  if (HYDERABAD_METRO_ALIASES.has(norm)) return 'Hyderabad';
  return PARKING_SERVICE_CITIES.find(c => c.toLowerCase() === norm);
}

export function areasFor(city: string): string[] {
  const key = Object.keys(PARKING_AREAS).find(c => c.toLowerCase() === city.trim().toLowerCase());
  return key ? [...PARKING_AREAS[key]].sort((a, b) => a.localeCompare(b)) : [];
}
