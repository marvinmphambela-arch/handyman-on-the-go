export function splitAddressSearch(query: string) {
  const trimmed = query.trim();
  const match = /^(\d+[a-z]?(?:[-/]\d+[a-z]?)?)\s+(?=[\p{L}\d])(.+)$/iu.exec(trimmed);
  return match ? { number: match[1], streetQuery: match[2] } : { number: "", streetQuery: trimmed };
}

export async function searchGautengAddresses(queryValue: string, signal: AbortSignal) {
  const { number: typedNumber, streetQuery } = splitAddressSearch(queryValue);
  async function search(query: string) {
    const params = new URLSearchParams({ q: `${query}, Gauteng, South Africa`, limit: "6", lang: "en", lat: "-26.2041", lon: "28.0473", bbox: "27.0,-27.5,29.5,-25.0" });
    const response = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, { signal: signal });
    if (!response.ok) throw new Error("Address search unavailable");
    const data = await response.json();
    return data.features ?? [];
  }

  const matches = await search(queryValue.trim());
  const features = !matches.length && typedNumber ? await search(streetQuery) : matches;
  const results = features.map((feature: any) => {
    const p = feature.properties ?? {};
    const suburbName = p.suburb || p.district || p.locality || (p.name !== p.housenumber ? p.name : "") || "";
    const cityName = p.city || p.county || p.state || "Gauteng";
    const providerNumber = typeof p.housenumber === "string" || typeof p.housenumber === "number"
      ? String(p.housenumber).trim() : "";
    const name = typeof p.name === "string" ? p.name.trim() : "";
    const namedAddress = splitAddressSearch(name);
    const numberedStreetName = p.street && namedAddress.number
      && namedAddress.streetQuery.toLowerCase() === String(p.street).trim().toLowerCase();
    const place = name === providerNumber || numberedStreetName ? "" : name;
    const street = p.street || place;
    const number = typedNumber || providerNumber || (numberedStreetName ? namedAddress.number : "");
    const addressWithoutNumber = [...new Set([street, place, suburbName, cityName, "South Africa"].filter(Boolean))].join(", ");
    const label = [number, addressWithoutNumber].filter(Boolean).join(" ");
    const coordinates = feature.geometry?.coordinates ?? [];
    return { label, publicArea: p.suburb || p.district || p.locality || p.city || p.county || "Gauteng", addressWithoutNumber, houseNumber: number, suburb: suburbName, city: cityName, longitude: Number(coordinates[0]), latitude: Number(coordinates[1]) };
  }).filter((item: { label: string }) => item.label);
  return results;
}
