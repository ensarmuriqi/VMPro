import countries from "i18n-iso-countries";
import english from "i18n-iso-countries/langs/en.json";

countries.registerLocale(english);

export const destinations = Object.entries(countries.getNames("en", { select: "official" }))
  .sort((left, right) => left[1].localeCompare(right[1]));
export const countryNames = Object.fromEntries(destinations);
