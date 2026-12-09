# Handleliste

Handleliste gjør det enkelt å huske hva du trenger, holde orden på faste varer og dele handlelister med andre.

## Stack

- Node.js 22.5 eller nyere
- Express for HTTP-ruting og middleware
- `cookie-parser` for sesjonscookies
- SQLite via Nodes innebygde `node:sqlite`
- Vanilla HTML, JavaScript og CSS
- En mock-leverandør for innlogging

## Kom i gang

Installer pakkene og start appen fra `src`-mappen:

```sh
npm ci
npm start
```

Åpne [http://localhost:3000](http://localhost:3000). Databasen `handleliste.sqlite` opprettes automatisk i prosjektmappen. For utvikling med automatisk omstart, bruk `npm run dev`. Sett `PORT` eller `HANDLELISTE_DB_PATH` for å velge en annen port eller databasefil.

Innloggingen simulerer Google- og Apple-pålogging: velg en knapp og skriv inn et visningsnavn. Bruk samme navn for å åpne den samme demobrukeren på nytt. Delingslenker lar andre brukere få tilgang til lister; alle som har lenken kan lese og endre listen.

## Funksjoner

- Opprett flere handlelister, bytt mellom egne og delte lister, og endre listenavn.
- Legg til varer med valgfrie notater og varetypen løpende eller engangshandel.
- Trykk på varen eller statusmerket for å veksle mellom «Kjøp» og «Kjøpt». Løpende varer som står som «Kjøpt» blir automatisk nedtonet som «Kjøpt» neste dag; når varen trykkes på, går den tilbake til «Kjøp».
- Engangsvarer som er kjøpt, fjernes automatisk når dagen er omme.
- Del en liste med en lenke. Alle med tilgang kan lese, endre og dele listen videre.

## Språk

Koden og dokumentasjonen er på engelsk. Brukergrensesnittet er på norsk; se [LANG.md](LANG.md).

## Datastruktur

SQLite lagrer brukere, økter, lister, listetilganger, delingslenker og varer. Se [DATA.md](DATA.md) for den konseptuelle datamodellen.

## Sikkerhet

Dette er en demonstrasjon for data med lav sensitivitet. Innloggingen er en mock-leverandør, ikke ekte Google- eller Apple-SSO, og delingslenker gir tilgang til alle som har lenken. Ikke bruk appen til sensitive data eller eksponer den offentlig uten å sette opp ekte autentisering, HTTPS og nødvendig tilgangskontroll.
