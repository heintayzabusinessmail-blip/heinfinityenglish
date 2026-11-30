import { DateTime } from 'luxon';
import { getActiveLanguage, toMyanmarDigits } from '../i18n';

export const DEFAULT_SCHOOL_TIMEZONE = 'Asia/Yangon';

const MY_WEEKDAYS = ['', 'တနင်္လာ', 'အင်္ဂါ', 'ဗုဒ္ဓဟူး', 'ကြာသပတေး', 'သောကြာ', 'စနေ', 'တနင်္ဂနွေ'];
const MY_MONTHS_SHORT = [
  '',
  'ဇန်',
  'ဖေ',
  'မတ်',
  'ဧပြီ',
  'မေ',
  'ဇွန်',
  'ဇူ',
  'ဩ',
  'စက်',
  'အောက်',
  'နို',
  'ဒီ',
];

function formatShortDate(dt: DateTime): string {
  if (getActiveLanguage() === 'my') {
    const wd = MY_WEEKDAYS[dt.weekday] || dt.toFormat('ccc');
    const mo = MY_MONTHS_SHORT[dt.month] || dt.toFormat('LLL');
    return toMyanmarDigits(`${wd} ${mo} ${dt.day}`);
  }
  return dt.toFormat('ccc d LLL');
}

export interface CountryTimeZoneOption {
  tz: string;
  city: string;
  label: string;
}

export interface WorldCountry {
  code: string; // ISO 3166-1 alpha-2
  name: string;
  flag: string;
  defaultTimeZone: string;
  timeZones: CountryTimeZoneOption[];
}

export function countryCodeToFlag(code: string): string {
  const clean = (code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (clean.length !== 2) return '🌐';
  return String.fromCodePoint(
    0x1f1e6 + clean.charCodeAt(0) - 65,
    0x1f1e6 + clean.charCodeAt(1) - 65
  );
}

export function getCountryFlag(code?: string): string {
  return countryCodeToFlag(code || 'MM');
}

// Multi-timezone countries with friendly city choices
const MULTI_ZONE_OVERRIDES: Record<string, CountryTimeZoneOption[]> = {
  US: [
    { tz: 'America/New_York', city: 'New York', label: 'New York / Eastern Time (ET)' },
    { tz: 'America/Chicago', city: 'Chicago', label: 'Chicago / Central Time (CT)' },
    { tz: 'America/Denver', city: 'Denver', label: 'Denver / Mountain Time (MT)' },
    { tz: 'America/Phoenix', city: 'Phoenix', label: 'Phoenix / Arizona (no DST)' },
    { tz: 'America/Los_Angeles', city: 'Los Angeles', label: 'Los Angeles / Pacific Time (PT)' },
    { tz: 'America/Anchorage', city: 'Anchorage', label: 'Anchorage / Alaska Time (AKT)' },
    { tz: 'Pacific/Honolulu', city: 'Honolulu', label: 'Honolulu / Hawaii Time (HT)' },
  ],
  CA: [
    { tz: 'America/Toronto', city: 'Toronto', label: 'Toronto / Eastern Time' },
    { tz: 'America/Vancouver', city: 'Vancouver', label: 'Vancouver / Pacific Time' },
    { tz: 'America/Edmonton', city: 'Calgary', label: 'Calgary & Edmonton / Mountain Time' },
    { tz: 'America/Winnipeg', city: 'Winnipeg', label: 'Winnipeg / Central Time' },
    { tz: 'America/Halifax', city: 'Halifax', label: 'Halifax / Atlantic Time' },
    { tz: 'America/St_Johns', city: "St. John's", label: "St. John's / Newfoundland Time" },
  ],
  AU: [
    { tz: 'Australia/Sydney', city: 'Sydney', label: 'Sydney & Melbourne (AEST/AEDT)' },
    { tz: 'Australia/Brisbane', city: 'Brisbane', label: 'Brisbane (AEST, no DST)' },
    { tz: 'Australia/Adelaide', city: 'Adelaide', label: 'Adelaide (ACST/ACDT)' },
    { tz: 'Australia/Perth', city: 'Perth', label: 'Perth (AWST)' },
    { tz: 'Australia/Darwin', city: 'Darwin', label: 'Darwin (ACST)' },
    { tz: 'Australia/Hobart', city: 'Hobart', label: 'Hobart (AEST/AEDT)' },
  ],
  ID: [
    { tz: 'Asia/Jakarta', city: 'Jakarta', label: 'Jakarta / Western Indonesia (WIB)' },
    { tz: 'Asia/Makassar', city: 'Bali / Makassar', label: 'Bali & Makassar / Central Indonesia (WITA)' },
    { tz: 'Asia/Jayapura', city: 'Jayapura', label: 'Jayapura / Eastern Indonesia (WIT)' },
  ],
  RU: [
    { tz: 'Europe/Moscow', city: 'Moscow', label: 'Moscow (MSK)' },
    { tz: 'Europe/Kaliningrad', city: 'Kaliningrad', label: 'Kaliningrad (EET)' },
    { tz: 'Asia/Yekaterinburg', city: 'Yekaterinburg', label: 'Yekaterinburg (YEKT)' },
    { tz: 'Asia/Novosibirsk', city: 'Novosibirsk', label: 'Novosibirsk (NOVT)' },
    { tz: 'Asia/Irkutsk', city: 'Irkutsk', label: 'Irkutsk (IRKT)' },
    { tz: 'Asia/Vladivostok', city: 'Vladivostok', label: 'Vladivostok (VLAT)' },
  ],
  BR: [
    { tz: 'America/Sao_Paulo', city: 'São Paulo', label: 'São Paulo / Brasília (BRT)' },
    { tz: 'America/Manaus', city: 'Manaus', label: 'Manaus / Amazon (AMT)' },
    { tz: 'America/Rio_Branco', city: 'Rio Branco', label: 'Rio Branco / Acre (ACT)' },
    { tz: 'America/Noronha', city: 'Noronha', label: 'Fernando de Noronha (FNT)' },
  ],
  MX: [
    { tz: 'America/Mexico_City', city: 'Mexico City', label: 'Mexico City / Central' },
    { tz: 'America/Cancun', city: 'Cancún', label: 'Cancún / Eastern' },
    { tz: 'America/Mazatlan', city: 'Mazatlán', label: 'Mazatlán / Pacific' },
    { tz: 'America/Tijuana', city: 'Tijuana', label: 'Tijuana / Northwest' },
  ],
  ES: [
    { tz: 'Europe/Madrid', city: 'Madrid', label: 'Madrid / Mainland Spain' },
    { tz: 'Atlantic/Canary', city: 'Canary Islands', label: 'Canary Islands (WET)' },
  ],
  PT: [
    { tz: 'Europe/Lisbon', city: 'Lisbon', label: 'Lisbon / Mainland Portugal' },
    { tz: 'Atlantic/Azores', city: 'Azores', label: 'Azores' },
  ],
  CL: [
    { tz: 'America/Santiago', city: 'Santiago', label: 'Santiago / Mainland Chile' },
    { tz: 'Pacific/Easter', city: 'Easter Island', label: 'Easter Island' },
  ],
  KZ: [
    { tz: 'Asia/Almaty', city: 'Almaty', label: 'Almaty & Astana' },
    { tz: 'Asia/Aqtau', city: 'Aktau', label: 'Aktau / Western Kazakhstan' },
  ],
  MN: [
    { tz: 'Asia/Ulaanbaatar', city: 'Ulaanbaatar', label: 'Ulaanbaatar' },
    { tz: 'Asia/Hovd', city: 'Hovd', label: 'Hovd / Western Mongolia' },
  ],
  MY: [
    { tz: 'Asia/Kuala_Lumpur', city: 'Kuala Lumpur', label: 'Kuala Lumpur (MYT)' },
    { tz: 'Asia/Kuching', city: 'Kuching', label: 'Kuching / Sabah & Sarawak (MYT)' },
  ],
  NZ: [
    { tz: 'Pacific/Auckland', city: 'Auckland', label: 'Auckland & Wellington (NZST/NZDT)' },
    { tz: 'Pacific/Chatham', city: 'Chatham Islands', label: 'Chatham Islands' },
  ],
  CN: [
    { tz: 'Asia/Shanghai', city: 'Beijing / Shanghai', label: 'Beijing & Shanghai (CST)' },
    { tz: 'Asia/Urumqi', city: 'Ürümqi', label: 'Ürümqi / Xinjiang' },
  ],
  EC: [
    { tz: 'America/Guayaquil', city: 'Quito / Guayaquil', label: 'Mainland Ecuador' },
    { tz: 'Pacific/Galapagos', city: 'Galápagos', label: 'Galápagos Islands' },
  ],
  CD: [
    { tz: 'Africa/Kinshasa', city: 'Kinshasa', label: 'Kinshasa (WAT)' },
    { tz: 'Africa/Lubumbashi', city: 'Lubumbashi', label: 'Lubumbashi (CAT)' },
  ],
};

// Complete ~195 world countries: [ISO2, Country Name, Primary IANA TZ, City Label]
const RAW_COUNTRIES: Array<[string, string, string, string]> = [
  ['MM', 'Myanmar', 'Asia/Yangon', 'Yangon'],
  ['TH', 'Thailand', 'Asia/Bangkok', 'Bangkok'],
  ['SG', 'Singapore', 'Asia/Singapore', 'Singapore'],
  ['MY', 'Malaysia', 'Asia/Kuala_Lumpur', 'Kuala Lumpur'],
  ['JP', 'Japan', 'Asia/Tokyo', 'Tokyo'],
  ['KR', 'South Korea', 'Asia/Seoul', 'Seoul'],
  ['US', 'United States', 'America/New_York', 'New York'],
  ['GB', 'United Kingdom', 'Europe/London', 'London'],
  ['AU', 'Australia', 'Australia/Sydney', 'Sydney'],
  ['CA', 'Canada', 'America/Toronto', 'Toronto'],
  ['AE', 'United Arab Emirates', 'Asia/Dubai', 'Dubai'],
  ['TW', 'Taiwan', 'Asia/Taipei', 'Taipei'],
  ['HK', 'Hong Kong', 'Asia/Hong_Kong', 'Hong Kong'],
  ['CN', 'China', 'Asia/Shanghai', 'Shanghai'],
  ['VN', 'Vietnam', 'Asia/Ho_Chi_Minh', 'Ho Chi Minh City'],
  ['ID', 'Indonesia', 'Asia/Jakarta', 'Jakarta'],
  ['PH', 'Philippines', 'Asia/Manila', 'Manila'],
  ['IN', 'India', 'Asia/Kolkata', 'Mumbai / Delhi'],
  ['DE', 'Germany', 'Europe/Berlin', 'Berlin'],
  ['FR', 'France', 'Europe/Paris', 'Paris'],
  ['NL', 'Netherlands', 'Europe/Amsterdam', 'Amsterdam'],
  ['NZ', 'New Zealand', 'Pacific/Auckland', 'Auckland'],
  // Rest of world alphabetically
  ['AF', 'Afghanistan', 'Asia/Kabul', 'Kabul'],
  ['AL', 'Albania', 'Europe/Tirane', 'Tirana'],
  ['DZ', 'Algeria', 'Africa/Algiers', 'Algiers'],
  ['AD', 'Andorra', 'Europe/Andorra', 'Andorra la Vella'],
  ['AO', 'Angola', 'Africa/Luanda', 'Luanda'],
  ['AG', 'Antigua and Barbuda', 'America/Antigua', "St. John's"],
  ['AR', 'Argentina', 'America/Argentina/Buenos_Aires', 'Buenos Aires'],
  ['AM', 'Armenia', 'Asia/Yerevan', 'Yerevan'],
  ['AT', 'Austria', 'Europe/Vienna', 'Vienna'],
  ['AZ', 'Azerbaijan', 'Asia/Baku', 'Baku'],
  ['BS', 'Bahamas', 'America/Nassau', 'Nassau'],
  ['BH', 'Bahrain', 'Asia/Bahrain', 'Manama'],
  ['BD', 'Bangladesh', 'Asia/Dhaka', 'Dhaka'],
  ['BB', 'Barbados', 'America/Barbados', 'Bridgetown'],
  ['BY', 'Belarus', 'Europe/Minsk', 'Minsk'],
  ['BE', 'Belgium', 'Europe/Brussels', 'Brussels'],
  ['BZ', 'Belize', 'America/Belize', 'Belize City'],
  ['BJ', 'Benin', 'Africa/Porto-Novo', 'Porto-Novo'],
  ['BT', 'Bhutan', 'Asia/Thimphu', 'Thimphu'],
  ['BO', 'Bolivia', 'America/La_Paz', 'La Paz'],
  ['BA', 'Bosnia and Herzegovina', 'Europe/Sarajevo', 'Sarajevo'],
  ['BW', 'Botswana', 'Africa/Gaborone', 'Gaborone'],
  ['BR', 'Brazil', 'America/Sao_Paulo', 'São Paulo'],
  ['BN', 'Brunei', 'Asia/Brunei', 'Bandar Seri Begawan'],
  ['BG', 'Bulgaria', 'Europe/Sofia', 'Sofia'],
  ['BF', 'Burkina Faso', 'Africa/Ouagadougou', 'Ouagadougou'],
  ['BI', 'Burundi', 'Africa/Bujumbura', 'Bujumbura'],
  ['CV', 'Cabo Verde', 'Atlantic/Cape_Verde', 'Praia'],
  ['KH', 'Cambodia', 'Asia/Phnom_Penh', 'Phnom Penh'],
  ['CM', 'Cameroon', 'Africa/Douala', 'Douala'],
  ['CF', 'Central African Republic', 'Africa/Bangui', 'Bangui'],
  ['TD', 'Chad', 'Africa/Ndjamena', "N'Djamena"],
  ['CL', 'Chile', 'America/Santiago', 'Santiago'],
  ['CO', 'Colombia', 'America/Bogota', 'Bogotá'],
  ['KM', 'Comoros', 'Indian/Comoro', 'Moroni'],
  ['CG', 'Congo', 'Africa/Brazzaville', 'Brazzaville'],
  ['CD', 'Congo (Democratic Republic)', 'Africa/Kinshasa', 'Kinshasa'],
  ['CR', 'Costa Rica', 'America/Costa_Rica', 'San José'],
  ['CI', "Côte d'Ivoire", 'Africa/Abidjan', 'Abidjan'],
  ['HR', 'Croatia', 'Europe/Zagreb', 'Zagreb'],
  ['CU', 'Cuba', 'America/Havana', 'Havana'],
  ['CY', 'Cyprus', 'Asia/Nicosia', 'Nicosia'],
  ['CZ', 'Czechia', 'Europe/Prague', 'Prague'],
  ['DK', 'Denmark', 'Europe/Copenhagen', 'Copenhagen'],
  ['DJ', 'Djibouti', 'Africa/Djibouti', 'Djibouti'],
  ['DM', 'Dominica', 'America/Dominica', 'Roseau'],
  ['DO', 'Dominican Republic', 'America/Santo_Domingo', 'Santo Domingo'],
  ['EC', 'Ecuador', 'America/Guayaquil', 'Quito'],
  ['EG', 'Egypt', 'Africa/Cairo', 'Cairo'],
  ['SV', 'El Salvador', 'America/El_Salvador', 'San Salvador'],
  ['GQ', 'Equatorial Guinea', 'Africa/Malabo', 'Malabo'],
  ['ER', 'Eritrea', 'Africa/Asmara', 'Asmara'],
  ['EE', 'Estonia', 'Europe/Tallinn', 'Tallinn'],
  ['SZ', 'Eswatini', 'Africa/Mbabane', 'Mbabane'],
  ['ET', 'Ethiopia', 'Africa/Addis_Ababa', 'Addis Ababa'],
  ['FJ', 'Fiji', 'Pacific/Fiji', 'Suva'],
  ['FI', 'Finland', 'Europe/Helsinki', 'Helsinki'],
  ['GA', 'Gabon', 'Africa/Libreville', 'Libreville'],
  ['GM', 'Gambia', 'Africa/Banjul', 'Banjul'],
  ['GE', 'Georgia', 'Asia/Tbilisi', 'Tbilisi'],
  ['GH', 'Ghana', 'Africa/Accra', 'Accra'],
  ['GR', 'Greece', 'Europe/Athens', 'Athens'],
  ['GD', 'Grenada', 'America/Grenada', "St. George's"],
  ['GT', 'Guatemala', 'America/Guatemala', 'Guatemala City'],
  ['GN', 'Guinea', 'Africa/Conakry', 'Conakry'],
  ['GW', 'Guinea-Bissau', 'Africa/Bissau', 'Bissau'],
  ['GY', 'Guyana', 'America/Guyana', 'Georgetown'],
  ['HT', 'Haiti', 'America/Port-au-Prince', 'Port-au-Prince'],
  ['HN', 'Honduras', 'America/Tegucigalpa', 'Tegucigalpa'],
  ['HU', 'Hungary', 'Europe/Budapest', 'Budapest'],
  ['IS', 'Iceland', 'Atlantic/Reykjavik', 'Reykjavík'],
  ['IR', 'Iran', 'Asia/Tehran', 'Tehran'],
  ['IQ', 'Iraq', 'Asia/Baghdad', 'Baghdad'],
  ['IE', 'Ireland', 'Europe/Dublin', 'Dublin'],
  ['IL', 'Israel', 'Asia/Jerusalem', 'Jerusalem'],
  ['IT', 'Italy', 'Europe/Rome', 'Rome'],
  ['JM', 'Jamaica', 'America/Jamaica', 'Kingston'],
  ['JO', 'Jordan', 'Asia/Amman', 'Amman'],
  ['KZ', 'Kazakhstan', 'Asia/Almaty', 'Almaty'],
  ['KE', 'Kenya', 'Africa/Nairobi', 'Nairobi'],
  ['KI', 'Kiribati', 'Pacific/Tarawa', 'Tarawa'],
  ['KP', 'North Korea', 'Asia/Pyongyang', 'Pyongyang'],
  ['KW', 'Kuwait', 'Asia/Kuwait', 'Kuwait City'],
  ['KG', 'Kyrgyzstan', 'Asia/Bishkek', 'Bishkek'],
  ['LA', 'Laos', 'Asia/Vientiane', 'Vientiane'],
  ['LV', 'Latvia', 'Europe/Riga', 'Riga'],
  ['LB', 'Lebanon', 'Asia/Beirut', 'Beirut'],
  ['LS', 'Lesotho', 'Africa/Maseru', 'Maseru'],
  ['LR', 'Liberia', 'Africa/Monrovia', 'Monrovia'],
  ['LY', 'Libya', 'Africa/Tripoli', 'Tripoli'],
  ['LI', 'Liechtenstein', 'Europe/Vaduz', 'Vaduz'],
  ['LT', 'Lithuania', 'Europe/Vilnius', 'Vilnius'],
  ['LU', 'Luxembourg', 'Europe/Luxembourg', 'Luxembourg'],
  ['MO', 'Macau', 'Asia/Macau', 'Macau'],
  ['MG', 'Madagascar', 'Indian/Antananarivo', 'Antananarivo'],
  ['MW', 'Malawi', 'Africa/Blantyre', 'Lilongwe'],
  ['MV', 'Maldives', 'Indian/Maldives', 'Malé'],
  ['ML', 'Mali', 'Africa/Bamako', 'Bamako'],
  ['MT', 'Malta', 'Europe/Malta', 'Valletta'],
  ['MH', 'Marshall Islands', 'Pacific/Majuro', 'Majuro'],
  ['MR', 'Mauritania', 'Africa/Nouakchott', 'Nouakchott'],
  ['MU', 'Mauritius', 'Indian/Mauritius', 'Port Louis'],
  ['MX', 'Mexico', 'America/Mexico_City', 'Mexico City'],
  ['FM', 'Micronesia', 'Pacific/Pohnpei', 'Palikir'],
  ['MD', 'Moldova', 'Europe/Chisinau', 'Chișinău'],
  ['MC', 'Monaco', 'Europe/Monaco', 'Monaco'],
  ['MN', 'Mongolia', 'Asia/Ulaanbaatar', 'Ulaanbaatar'],
  ['ME', 'Montenegro', 'Europe/Podgorica', 'Podgorica'],
  ['MA', 'Morocco', 'Africa/Casablanca', 'Casablanca'],
  ['MZ', 'Mozambique', 'Africa/Maputo', 'Maputo'],
  ['NA', 'Namibia', 'Africa/Windhoek', 'Windhoek'],
  ['NR', 'Nauru', 'Pacific/Nauru', 'Yaren'],
  ['NP', 'Nepal', 'Asia/Kathmandu', 'Kathmandu'],
  ['NI', 'Nicaragua', 'America/Managua', 'Managua'],
  ['NE', 'Niger', 'Africa/Niamey', 'Niamey'],
  ['NG', 'Nigeria', 'Africa/Lagos', 'Lagos'],
  ['MK', 'North Macedonia', 'Europe/Skopje', 'Skopje'],
  ['NO', 'Norway', 'Europe/Oslo', 'Oslo'],
  ['OM', 'Oman', 'Asia/Muscat', 'Muscat'],
  ['PK', 'Pakistan', 'Asia/Karachi', 'Karachi'],
  ['PW', 'Palau', 'Pacific/Palau', 'Ngerulmud'],
  ['PS', 'Palestine', 'Asia/Hebron', 'Ramallah'],
  ['PA', 'Panama', 'America/Panama', 'Panama City'],
  ['PG', 'Papua New Guinea', 'Pacific/Port_Moresby', 'Port Moresby'],
  ['PY', 'Paraguay', 'America/Asuncion', 'Asunción'],
  ['PE', 'Peru', 'America/Lima', 'Lima'],
  ['PL', 'Poland', 'Europe/Warsaw', 'Warsaw'],
  ['PT', 'Portugal', 'Europe/Lisbon', 'Lisbon'],
  ['QA', 'Qatar', 'Asia/Qatar', 'Doha'],
  ['RO', 'Romania', 'Europe/Bucharest', 'Bucharest'],
  ['RU', 'Russia', 'Europe/Moscow', 'Moscow'],
  ['RW', 'Rwanda', 'Africa/Kigali', 'Kigali'],
  ['KN', 'Saint Kitts and Nevis', 'America/St_Kitts', 'Basseterre'],
  ['LC', 'Saint Lucia', 'America/St_Lucia', 'Castries'],
  ['VC', 'Saint Vincent and the Grenadines', 'America/St_Vincent', 'Kingstown'],
  ['WS', 'Samoa', 'Pacific/Apia', 'Apia'],
  ['SM', 'San Marino', 'Europe/San_Marino', 'San Marino'],
  ['ST', 'São Tomé and Príncipe', 'Africa/Sao_Tome', 'São Tomé'],
  ['SA', 'Saudi Arabia', 'Asia/Riyadh', 'Riyadh'],
  ['SN', 'Senegal', 'Africa/Dakar', 'Dakar'],
  ['RS', 'Serbia', 'Europe/Belgrade', 'Belgrade'],
  ['SC', 'Seychelles', 'Indian/Mahe', 'Victoria'],
  ['SL', 'Sierra Leone', 'Africa/Freetown', 'Freetown'],
  ['SK', 'Slovakia', 'Europe/Bratislava', 'Bratislava'],
  ['SI', 'Slovenia', 'Europe/Ljubljana', 'Ljubljana'],
  ['SB', 'Solomon Islands', 'Pacific/Guadalcanal', 'Honiara'],
  ['SO', 'Somalia', 'Africa/Mogadishu', 'Mogadishu'],
  ['ZA', 'South Africa', 'Africa/Johannesburg', 'Johannesburg'],
  ['SS', 'South Sudan', 'Africa/Juba', 'Juba'],
  ['ES', 'Spain', 'Europe/Madrid', 'Madrid'],
  ['LK', 'Sri Lanka', 'Asia/Colombo', 'Colombo'],
  ['SD', 'Sudan', 'Africa/Khartoum', 'Khartoum'],
  ['SR', 'Suriname', 'America/Paramaribo', 'Paramaribo'],
  ['SE', 'Sweden', 'Europe/Stockholm', 'Stockholm'],
  ['CH', 'Switzerland', 'Europe/Zurich', 'Zurich'],
  ['SY', 'Syria', 'Asia/Damascus', 'Damascus'],
  ['TJ', 'Tajikistan', 'Asia/Dushanbe', 'Dushanbe'],
  ['TZ', 'Tanzania', 'Africa/Dar_es_Salaam', 'Dar es Salaam'],
  ['TL', 'Timor-Leste', 'Asia/Dili', 'Dili'],
  ['TG', 'Togo', 'Africa/Lome', 'Lomé'],
  ['TO', 'Tonga', 'Pacific/Tongatapu', "Nuku'alofa"],
  ['TT', 'Trinidad and Tobago', 'America/Port_of_Spain', 'Port of Spain'],
  ['TN', 'Tunisia', 'Africa/Tunis', 'Tunis'],
  ['TR', 'Turkey', 'Europe/Istanbul', 'Istanbul'],
  ['TM', 'Turkmenistan', 'Asia/Ashgabat', 'Ashgabat'],
  ['TV', 'Tuvalu', 'Pacific/Funafuti', 'Funafuti'],
  ['UG', 'Uganda', 'Africa/Kampala', 'Kampala'],
  ['UA', 'Ukraine', 'Europe/Kyiv', 'Kyiv'],
  ['UY', 'Uruguay', 'America/Montevideo', 'Montevideo'],
  ['UZ', 'Uzbekistan', 'Asia/Tashkent', 'Tashkent'],
  ['VU', 'Vanuatu', 'Pacific/Efate', 'Port Vila'],
  ['VA', 'Vatican City', 'Europe/Vatican', 'Vatican City'],
  ['VE', 'Venezuela', 'America/Caracas', 'Caracas'],
  ['YE', 'Yemen', 'Asia/Aden', 'Sanaa'],
  ['ZM', 'Zambia', 'Africa/Lusaka', 'Lusaka'],
  ['ZW', 'Zimbabwe', 'Africa/Harare', 'Harare'],
];

export const WORLD_COUNTRIES: WorldCountry[] = RAW_COUNTRIES.map(([code, name, defaultTz, city]) => {
  const multi = MULTI_ZONE_OVERRIDES[code];
  return {
    code,
    name,
    flag: countryCodeToFlag(code),
    defaultTimeZone: defaultTz,
    timeZones: multi || [{ tz: defaultTz, city, label: `${city} (${defaultTz})` }],
  };
});

// Common timezone aliases (older IANA names -> canonical entry)
const TZ_ALIASES: Record<string, string> = {
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Europe/Kiev': 'Europe/Kyiv',
  'US/Eastern': 'America/New_York',
  'US/Central': 'America/Chicago',
  'US/Mountain': 'America/Denver',
  'US/Pacific': 'America/Los_Angeles',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Australia/Melbourne': 'Australia/Sydney',
};

export function normalizeTimeZone(tz?: string): string {
  if (!tz || typeof tz !== 'string') return DEFAULT_SCHOOL_TIMEZONE;
  const trimmed = tz.trim();
  const mapped = TZ_ALIASES[trimmed] || trimmed;
  const dt = DateTime.now().setZone(mapped);
  return dt.isValid ? mapped : DEFAULT_SCHOOL_TIMEZONE;
}

export function detectBrowserTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return normalizeTimeZone(resolved);
  } catch {
    return DEFAULT_SCHOOL_TIMEZONE;
  }
}

export function findCountryByCode(code?: string): WorldCountry | undefined {
  if (!code) return undefined;
  const upper = code.trim().toUpperCase();
  return WORLD_COUNTRIES.find((c) => c.code === upper);
}

export function findCountryByName(name?: string): WorldCountry | undefined {
  if (!name) return undefined;
  const lower = name.trim().toLowerCase();
  return WORLD_COUNTRIES.find((c) => c.name.toLowerCase() === lower);
}

export function suggestCountryFromTimeZone(timeZone: string): {
  country: WorldCountry;
  tzOption: CountryTimeZoneOption;
} {
  const norm = normalizeTimeZone(timeZone);
  for (const country of WORLD_COUNTRIES) {
    const found = country.timeZones.find((opt) => opt.tz === norm);
    if (found) return { country, tzOption: found };
  }
  // Fallback: match by prefix region or default to Myanmar
  const cityPart = norm.split('/').pop()?.replace(/_/g, ' ') || norm;
  const fallbackCountry = findCountryByCode('MM')!;
  return {
    country: fallbackCountry,
    tzOption: { tz: norm, city: cityPart, label: `${cityPart} (${norm})` },
  };
}

export function getCityLabelForTimeZone(timeZone?: string): string {
  const norm = normalizeTimeZone(timeZone);
  for (const country of WORLD_COUNTRIES) {
    const found = country.timeZones.find((opt) => opt.tz === norm);
    if (found) return found.city;
  }
  return norm.split('/').pop()?.replace(/_/g, ' ') || 'Yangon';
}

export function getSchoolTimeZoneLabel(schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE): string {
  const norm = normalizeTimeZone(schoolTimeZone);
  if (norm === 'Asia/Yangon') return 'Myanmar time';
  return `${getCityLabelForTimeZone(norm)} time`;
}

export function getTimeZoneOffsetSummary(timeZone: string): string {
  const dt = DateTime.now().setZone(normalizeTimeZone(timeZone));
  if (!dt.isValid) return 'UTC+06:30';
  return `UTC${dt.toFormat('ZZ')}`;
}

export function getShortTimeZoneLabel(timeZone?: string): string {
  const norm = normalizeTimeZone(timeZone);
  const city = getCityLabelForTimeZone(norm);
  const offset = getTimeZoneOffsetSummary(norm);
  return `${city} (${offset})`;
}

/**
 * Convert a wall-clock date (YYYY-MM-DD) + time (HH:mm) in sourceTimeZone into exact UTC ISO string.
 */
export function zonedDateTimeToUtcIso(
  dateYmd: string,
  timeHm: string,
  sourceTimeZone = DEFAULT_SCHOOL_TIMEZONE
): string {
  const cleanDate = (dateYmd || '').slice(0, 10);
  const cleanTime = (timeHm || '19:00').slice(0, 5);
  const dt = DateTime.fromISO(`${cleanDate}T${cleanTime}`, {
    zone: normalizeTimeZone(sourceTimeZone),
  });
  if (!dt.isValid) {
    return new Date().toISOString();
  }
  return dt.toUTC().toISO() || new Date().toISOString();
}

export function computeSessionUtcRange(
  dateYmd: string,
  startHm: string,
  endHm?: string,
  durationMinutes?: number,
  sourceTimeZone = DEFAULT_SCHOOL_TIMEZONE
): { startAtUtc: string; endAtUtc: string; createdInTimeZone: string } {
  const zone = normalizeTimeZone(sourceTimeZone);
  const cleanDate = (dateYmd || '').slice(0, 10);
  const cleanStart = (startHm || '19:00').slice(0, 5);
  const startDt = DateTime.fromISO(`${cleanDate}T${cleanStart}`, { zone });
  if (!startDt.isValid) {
    const now = DateTime.utc();
    return {
      startAtUtc: now.toISO() || new Date().toISOString(),
      endAtUtc: now.plus({ minutes: durationMinutes || 60 }).toISO() || new Date().toISOString(),
      createdInTimeZone: zone,
    };
  }
  let endDt: DateTime;
  if (endHm && /^\d{2}:\d{2}/.test(endHm)) {
    endDt = DateTime.fromISO(`${cleanDate}T${endHm.slice(0, 5)}`, { zone });
    if (!endDt.isValid || endDt <= startDt) {
      endDt = endDt.isValid ? endDt.plus({ days: 1 }) : startDt.plus({ minutes: durationMinutes || 60 });
    }
  } else {
    endDt = startDt.plus({ minutes: durationMinutes || 60 });
  }
  return {
    startAtUtc: startDt.toUTC().toISO() || new Date().toISOString(),
    endAtUtc: endDt.toUTC().toISO() || new Date().toISOString(),
    createdInTimeZone: zone,
  };
}

function format12Hour(dt: DateTime): string {
  const mins = dt.minute;
  const hour12 = dt.hour % 12 === 0 ? 12 : dt.hour % 12;
  if (getActiveLanguage() === 'my') {
    const period = dt.hour >= 12 ? 'ညနေ' : 'နံနက်';
    return toMyanmarDigits(`${period} ${hour12}:${String(mins).padStart(2, '0')}`);
  }
  const ampm = dt.hour >= 12 ? 'pm' : 'am';
  return `${hour12}:${String(mins).padStart(2, '0')} ${ampm}`;
}

export interface FormattedSessionTime {
  primary: string; // e.g. "Tue 2 Dec, 7:00 pm (your time · Bangkok)"
  primaryCompact: string; // e.g. "Tue 2 Dec, 7:00 pm"
  schoolSecondary: string; // e.g. "6:30 pm Myanmar time"
  localDateYmd: string; // YYYY-MM-DD in targetTimeZone
  localDateShort: string; // e.g. "Tue 2 Dec"
  localTimeShort: string; // e.g. "7:00 pm"
  localEndTimeShort: string; // e.g. "8:30 pm"
  schoolDateYmd: string;
  schoolDateShort: string;
  schoolTimeShort: string;
  cityLabel: string;
  dateShifted: boolean;
  dateShiftLabel: string; // e.g. "Different date from Myanmar (Tue 2 Dec in New York vs Wed 3 Dec in Myanmar)"
  startAtUtc: string;
  endAtUtc: string;
}

export function normalizeUtcIsoString(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'object' && val !== null) {
    if ('toDate' in val && typeof (val as { toDate?: unknown }).toDate === 'function') {
      try {
        return (val as { toDate: () => Date }).toDate().toISOString();
      } catch {
        return '';
      }
    }
    if ('seconds' in val && typeof (val as { seconds?: unknown }).seconds === 'number') {
      try {
        return new Date((val as { seconds: number }).seconds * 1000).toISOString();
      } catch {
        return '';
      }
    }
  }
  return '';
}

export function computeEndDateForDurationMonths(
  startDate: string,
  months: 1 | 2 | 3 | 6
): string {
  const dt = DateTime.fromISO(startDate, { zone: 'utc' });
  if (!dt.isValid) return startDate;
  return dt.plus({ months }).minus({ days: 1 }).toFormat('yyyy-MM-dd');
}

export function detectDurationPreset(
  startDate: string,
  endDate: string
): '1m' | '2m' | '3m' | '6m' | 'custom' {
  if (!startDate || !endDate) return '3m';
  if (endDate === computeEndDateForDurationMonths(startDate, 1)) return '1m';
  if (endDate === computeEndDateForDurationMonths(startDate, 2)) return '2m';
  if (endDate === computeEndDateForDurationMonths(startDate, 3)) return '3m';
  if (endDate === computeEndDateForDurationMonths(startDate, 6)) return '6m';
  return 'custom';
}

export function formatDurationSummaryLabel(
  startDate: string,
  endDate: string,
  preset?: '1m' | '2m' | '3m' | '6m' | 'custom'
): string {
  const isMy = getActiveLanguage() === 'my';
  const effectivePreset = preset || detectDurationPreset(startDate, endDate);
  if (effectivePreset === '1m') return isMy ? `${toMyanmarDigits('1')} လ` : '1 month';
  if (effectivePreset === '2m') return isMy ? `${toMyanmarDigits('2')} လ` : '2 months';
  if (effectivePreset === '3m') return isMy ? `${toMyanmarDigits('3')} လ` : '3 months';
  if (effectivePreset === '6m') return isMy ? `${toMyanmarDigits('6')} လ` : '6 months';

  const s = DateTime.fromISO(startDate, { zone: 'utc' });
  const e = DateTime.fromISO(endDate, { zone: 'utc' });
  if (!s.isValid || !e.isValid || e < s) return isMy ? 'စိတ်ကြိုက်ကာလ' : 'custom dates';
  const days = Math.round(e.diff(s, 'days').days) + 1;
  if (days >= 27 && days <= 32) return isMy ? `${toMyanmarDigits('1')} လ` : '1 month';
  if (days >= 57 && days <= 63) return isMy ? `${toMyanmarDigits('2')} လ` : '2 months';
  if (days >= 87 && days <= 93) return isMy ? `${toMyanmarDigits('3')} လ` : '3 months';
  if (days >= 178 && days <= 186) return isMy ? `${toMyanmarDigits('6')} လ` : '6 months';
  const weeks = Math.max(1, Math.round(days / 7));
  return isMy
    ? `${toMyanmarDigits(String(weeks))} ပတ်`
    : `${weeks} week${weeks === 1 ? '' : 's'}`;
}

export interface SessionAttendanceWindowInfo {
  state: 'future' | 'open' | 'past_locked';
  startMs: number;
  opensAtMs: number;
  closesAtMs: number;
  startIsoUtc: string;
  endIsoUtc: string;
}

export function getSessionAttendanceWindowState(
  session: {
    date: string;
    startTimeMmt: string;
    endTimeMmt?: string;
    durationHours?: number;
    startAtUtc?: unknown;
    endAtUtc?: unknown;
    createdInTimeZone?: string;
  },
  nowMs = Date.now(),
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE
): SessionAttendanceWindowInfo {
  const durationMinutes = Math.max(15, Math.round((session.durationHours || 1.5) * 60));
  const computed = computeSessionUtcRange(
    session.date,
    session.startTimeMmt || '19:00',
    session.endTimeMmt,
    durationMinutes,
    session.createdInTimeZone || schoolTimeZone
  );
  const startIso = normalizeUtcIsoString(session.startAtUtc) || computed.startAtUtc;
  const endIso = normalizeUtcIsoString(session.endAtUtc) || computed.endAtUtc;
  const parsedStart = Date.parse(startIso);
  const startMs = Number.isFinite(parsedStart) ? parsedStart : Date.parse(computed.startAtUtc);
  const opensAtMs = startMs - 15 * 60 * 1000; // 15 minutes before start
  const closesAtMs = startMs + 7 * 24 * 60 * 60 * 1000; // 7 days after start

  let state: 'future' | 'open' | 'past_locked' = 'open';
  if (nowMs < opensAtMs) {
    state = 'future';
  } else if (nowMs > closesAtMs) {
    state = 'past_locked';
  }

  return {
    state,
    startMs,
    opensAtMs,
    closesAtMs,
    startIsoUtc: startIso,
    endIsoUtc: endIso,
  };
}

export function formatSessionLocalTime(params: {
  startAtUtc?: string | unknown;
  endAtUtc?: string | unknown;
  date?: string;
  startTimeMmt?: string;
  endTimeMmt?: string;
  durationMinutes?: number;
  sourceTimeZone?: string;
  targetTimeZone: string;
  schoolTimeZone?: string;
  contextLabel?: string; // default "your time"
}): FormattedSessionTime {
  const schoolZone = normalizeTimeZone(params.schoolTimeZone || DEFAULT_SCHOOL_TIMEZONE);
  const sourceZone = normalizeTimeZone(params.sourceTimeZone || schoolZone);
  const targetZone = normalizeTimeZone(params.targetTimeZone);
  const contextLabel = params.contextLabel ?? 'your time';

  let startUtcDt: DateTime;
  let endUtcDt: DateTime;

  const startIso = normalizeUtcIsoString(params.startAtUtc);
  const endIso = normalizeUtcIsoString(params.endAtUtc);

  if (startIso) {
    startUtcDt = DateTime.fromISO(startIso, { zone: 'utc' });
    endUtcDt = endIso
      ? DateTime.fromISO(endIso, { zone: 'utc' })
      : startUtcDt.plus({ minutes: params.durationMinutes || 60 });
  } else {
    const computed = computeSessionUtcRange(
      params.date || DateTime.now().setZone(sourceZone).toFormat('yyyy-MM-dd'),
      params.startTimeMmt || '19:00',
      params.endTimeMmt,
      params.durationMinutes || 60,
      sourceZone
    );
    startUtcDt = DateTime.fromISO(computed.startAtUtc, { zone: 'utc' });
    endUtcDt = DateTime.fromISO(computed.endAtUtc, { zone: 'utc' });
  }

  if (!startUtcDt.isValid) {
    startUtcDt = DateTime.utc();
    endUtcDt = startUtcDt.plus({ minutes: 60 });
  }
  if (!endUtcDt.isValid) {
    endUtcDt = startUtcDt.plus({ minutes: 60 });
  }

  const localStart = startUtcDt.setZone(targetZone);
  const localEnd = endUtcDt.setZone(targetZone);
  const schoolStart = startUtcDt.setZone(schoolZone);

  const isMy = getActiveLanguage() === 'my';
  const localDateYmd = localStart.toFormat('yyyy-MM-dd');
  const schoolDateYmd = schoolStart.toFormat('yyyy-MM-dd');
  const localDateShort = formatShortDate(localStart);
  const schoolDateShort = formatShortDate(schoolStart);
  const localTimeShort = format12Hour(localStart);
  const localEndTimeShort = format12Hour(localEnd);
  const schoolTimeShort = format12Hour(schoolStart);
  const cityLabel = getCityLabelForTimeZone(targetZone);
  const schoolZoneLabel = isMy && schoolZone === 'Asia/Yangon' ? 'မြန်မာစံတော်ချိန်' : getSchoolTimeZoneLabel(schoolZone);

  const dateShifted = localDateYmd !== schoolDateYmd;
  const dateShiftLabel = dateShifted
    ? isMy
      ? `${cityLabel} တွင် ${localDateShort} (${schoolZoneLabel} ${schoolDateShort} ${schoolTimeShort})`
      : `${localDateShort} in ${cityLabel} (${schoolDateShort} ${schoolTimeShort} ${schoolZoneLabel})`
    : '';

  const primaryCompact = `${localDateShort}, ${localTimeShort}`;
  const resolvedContextLabel = isMy && contextLabel === 'your time' ? 'သင့်အချိန်' : contextLabel;
  const qualifier = resolvedContextLabel ? `${resolvedContextLabel} · ${cityLabel}` : cityLabel;
  const primary = `${primaryCompact} (${qualifier})`;
  const schoolSecondary = dateShifted
    ? `${schoolDateShort}, ${schoolTimeShort} ${schoolZoneLabel}`
    : `${schoolTimeShort} ${schoolZoneLabel}`;

  return {
    primary,
    primaryCompact,
    schoolSecondary,
    localDateYmd,
    localDateShort,
    localTimeShort,
    localEndTimeShort,
    schoolDateYmd,
    schoolDateShort,
    schoolTimeShort,
    cityLabel,
    dateShifted,
    dateShiftLabel,
    startAtUtc: startUtcDt.toISO() || '',
    endAtUtc: endUtcDt.toISO() || '',
  };
}

/**
 * Format a recurring class schedule (e.g., ["Mon", "Wed"] at "19:30" in Asia/Yangon) into targetTimeZone.
 * Handles weekday shifts when local time crosses midnight (e.g., late evening MMT -> morning or previous day in US).
 */
export function formatRecurringScheduleInTimeZone(params: {
  scheduleDays: string[];
  scheduleTimeMmt: string;
  durationMinutes?: number;
  sourceTimeZone?: string;
  targetTimeZone: string;
  schoolTimeZone?: string;
  referenceDateYmd?: string;
}): {
  localDays: string[];
  localTimeShort: string;
  localSummary: string;
  schoolSummary: string;
  cityLabel: string;
  dayShifted: boolean;
} {
  const schoolZone = normalizeTimeZone(params.schoolTimeZone || DEFAULT_SCHOOL_TIMEZONE);
  const sourceZone = normalizeTimeZone(params.sourceTimeZone || schoolZone);
  const targetZone = normalizeTimeZone(params.targetTimeZone);
  const cityLabel = getCityLabelForTimeZone(targetZone);
  const schoolZoneLabel = getSchoolTimeZoneLabel(schoolZone);

  const dayNameToLuxonWeekday: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  const luxonWeekdayToShort = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const [hh, mm] = (params.scheduleTimeMmt || '19:00').split(':').map(Number);
  const baseRef = params.referenceDateYmd
    ? DateTime.fromISO(params.referenceDateYmd, { zone: sourceZone })
    : DateTime.now().setZone(sourceZone);

  let dayShifted = false;
  let sampleLocalStart: DateTime | null = null;
  let sampleSchoolStart: DateTime | null = null;
  const mappedDays: string[] = [];

  for (const dayShort of params.scheduleDays || []) {
    const targetWeekday = dayNameToLuxonWeekday[dayShort];
    if (!targetWeekday) {
      mappedDays.push(dayShort);
      continue;
    }
    const diff = (targetWeekday - baseRef.weekday + 7) % 7;
    const srcDt = baseRef
      .plus({ days: diff })
      .set({ hour: hh || 19, minute: mm || 0, second: 0, millisecond: 0 });
    const locDt = srcDt.setZone(targetZone);
    const schDt = srcDt.setZone(schoolZone);
    if (!sampleLocalStart) sampleLocalStart = locDt;
    if (!sampleSchoolStart) sampleSchoolStart = schDt;
    const mapped = luxonWeekdayToShort[locDt.weekday] || dayShort;
    if (mapped !== dayShort) dayShifted = true;
    mappedDays.push(mapped);
  }

  if (!sampleLocalStart || !sampleSchoolStart) {
    const fallbackSrc = baseRef.set({ hour: hh || 19, minute: mm || 0, second: 0, millisecond: 0 });
    sampleLocalStart = fallbackSrc.setZone(targetZone);
    sampleSchoolStart = fallbackSrc.setZone(schoolZone);
  }

  const isMy = getActiveLanguage() === 'my';
  const dayShortToMy: Record<string, string> = {
    Mon: 'တနင်္လာ',
    Tue: 'အင်္ဂါ',
    Wed: 'ဗုဒ္ဓဟူး',
    Thu: 'ကြာသပတေး',
    Fri: 'သောကြာ',
    Sat: 'စနေ',
    Sun: 'တနင်္ဂနွေ',
  };
  const localTimeShort = format12Hour(sampleLocalStart);
  const schoolTimeShort = format12Hour(sampleSchoolStart);
  const localizedDays = isMy ? mappedDays.map((d) => dayShortToMy[d] || d) : mappedDays;
  const localizedSchoolDays = isMy
    ? (params.scheduleDays || []).map((d) => dayShortToMy[d] || d)
    : params.scheduleDays || [];
  const daysText = localizedDays.length ? localizedDays.join('၊ ') : isMy ? 'အချိန်ဇယား' : 'Schedule';
  const schoolDaysText = localizedSchoolDays.join(isMy ? '၊ ' : ', ');
  const resolvedSchoolZoneLabel =
    isMy && schoolZone === 'Asia/Yangon' ? 'မြန်မာစံတော်ချိန်' : schoolZoneLabel;

  return {
    localDays: localizedDays,
    localTimeShort,
    localSummary: isMy
      ? `${daysText} · ${localTimeShort} (သင့်အချိန် · ${cityLabel})`
      : `${mappedDays.length ? mappedDays.join(', ') : 'Schedule'} · ${localTimeShort} (your time · ${cityLabel})`,
    schoolSummary: `${schoolDaysText ? `${schoolDaysText} · ` : ''}${schoolTimeShort} ${resolvedSchoolZoneLabel}`,
    cityLabel,
    dayShifted,
  };
}

/**
 * Format an ISO timestamp or YYYY-MM-DD / YYYY-MM-DDTHH:mm deadline/quiz window in targetTimeZone.
 */
export function formatDeadlineInTimeZone(
  value: string | undefined,
  targetTimeZone: string,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE
): { localLabel: string; schoolLabel: string; dateShifted: boolean } | null {
  if (!value) return null;
  const schoolZone = normalizeTimeZone(schoolTimeZone);
  const targetZone = normalizeTimeZone(targetTimeZone);
  const trimmed = value.trim();

  let dt: DateTime;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    // Date-only deadline defaults to 23:59 in school timezone
    dt = DateTime.fromISO(`${trimmed}T23:59`, { zone: schoolZone });
  } else if (trimmed.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(trimmed)) {
    dt = DateTime.fromISO(trimmed, { zone: 'utc' });
  } else {
    dt = DateTime.fromISO(trimmed, { zone: schoolZone });
  }
  if (!dt.isValid) return null;

  const localDt = dt.setZone(targetZone);
  const schoolDt = dt.setZone(schoolZone);
  const cityLabel = getCityLabelForTimeZone(targetZone);
  const dateShifted = localDt.toFormat('yyyy-MM-dd') !== schoolDt.toFormat('yyyy-MM-dd');

  const isMy = getActiveLanguage() === 'my';
  const schoolZoneLabel =
    isMy && schoolZone === 'Asia/Yangon' ? 'မြန်မာစံတော်ချိန်' : getSchoolTimeZoneLabel(schoolZone);

  return {
    localLabel: `${formatShortDate(localDt)}, ${format12Hour(localDt)} (${cityLabel})`,
    schoolLabel: `${formatShortDate(schoolDt)}, ${format12Hour(schoolDt)} ${schoolZoneLabel}`,
    dateShifted,
  };
}

/**
 * Compute exact 24-hour and 1-hour class reminder timestamps from exact UTC start.
 */
export function computeSessionReminders(
  startAtUtc: string,
  targetTimeZone: string
): {
  reminder24hUtc: string;
  reminder1hUtc: string;
  reminder24hLocal: string;
  reminder1hLocal: string;
} {
  const zone = normalizeTimeZone(targetTimeZone);
  const startDt = DateTime.fromISO(startAtUtc, { zone: 'utc' });
  const r24 = startDt.minus({ hours: 24 });
  const r1 = startDt.minus({ hours: 1 });
  const city = getCityLabelForTimeZone(zone);
  const r24Loc = r24.setZone(zone);
  const r1Loc = r1.setZone(zone);
  return {
    reminder24hUtc: r24.toISO() || '',
    reminder1hUtc: r1.toISO() || '',
    reminder24hLocal: `${r24Loc.toFormat('ccc d LLL')}, ${format12Hour(r24Loc)} (${city})`,
    reminder1hLocal: `${r1Loc.toFormat('ccc d LLL')}, ${format12Hour(r1Loc)} (${city})`,
  };
}

function toIcsUtcStamp(isoUtc: string): string {
  const dt = DateTime.fromISO(isoUtc, { zone: 'utc' });
  if (!dt.isValid) return DateTime.utc().toFormat("yyyyMMdd'T'HHmmss'Z'");
  return dt.toFormat("yyyyMMdd'T'HHmmss'Z'");
}

function escapeIcsText(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export interface CalendarExportEvent {
  uid?: string;
  title: string;
  description?: string;
  location?: string;
  startAtUtc: string;
  endAtUtc: string;
  timeZone?: string;
}

/**
 * Build a Google Calendar "Add event" URL using exact UTC timestamps (Z) and optional ctz display hint.
 */
export function buildGoogleCalendarUrl(event: CalendarExportEvent): string {
  const dates = `${toIcsUtcStamp(event.startAtUtc)}/${toIcsUtcStamp(event.endAtUtc)}`;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates,
    details: event.description || 'Heinfinity English live online class.',
    location: event.location || 'Online live class',
  });
  if (event.timeZone) {
    params.set('ctz', normalizeTimeZone(event.timeZone));
  }
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Build an RFC 5545 compliant .ics file with UTC DTSTART/DTEND and 24h + 1h VALARM reminders.
 */
export function buildSessionIcsContent(event: CalendarExportEvent): string {
  const nowStamp = DateTime.utc().toFormat("yyyyMMdd'T'HHmmss'Z'");
  const startStamp = toIcsUtcStamp(event.startAtUtc);
  const endStamp = toIcsUtcStamp(event.endAtUtc);
  const uid = `${(event.uid || `heinfinity-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '')}@heinfinityenglish.com`;
  const tz = normalizeTimeZone(event.timeZone || DEFAULT_SCHOOL_TIMEZONE);

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Heinfinity English//World Schedule//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-TIMEZONE:${tz}`,
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART:${startStamp}`,
    `DTEND:${endStamp}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `DESCRIPTION:${escapeIcsText(event.description || 'Heinfinity English live class')}`,
    `LOCATION:${escapeIcsText(event.location || 'Online')}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT24H',
    'ACTION:DISPLAY',
    'DESCRIPTION:Heinfinity English class starts in 24 hours',
    'END:VALARM',
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    'DESCRIPTION:Heinfinity English class starts in 1 hour',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function downloadSessionIcs(event: CalendarExportEvent): void {
  const ics = buildSessionIcsContent(event);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = (event.title || 'heinfinity-class')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  a.href = url;
  a.download = `${safeName || 'heinfinity-class'}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
