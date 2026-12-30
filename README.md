# Year in trips

![A made-up year: a small plane flying between Amman, Abu Dhabi, Istanbul and London on a pixel map](docs/sample.webp)

The "my journey" map video for Instagram, made on your own device. You give it your Google Maps Timeline file and it gives you a video of every trip, with the flights, countries and kilometres counted.

**You don't give your data to anybody.** Your file is read on your own device, by one page that isn't able to send it anywhere.

[**Download it**](https://omarnjadallah.github.io/year-in-trips/) · [watch the sample as MP4](docs/sample.mp4)

![Three looks: Pixel, Map and Night](docs/looks.jpg)

## Use it without trusting us

A website can say "local", but you can't see that by looking at it. With no internet there is nowhere for your data to go, so:

**On a computer**

1. Press **Download this page** on [the web page](https://omarnjadallah.github.io/year-in-trips/), or take [`index.html`](index.html) from here ("Download raw file"). That one file is the whole thing.
2. Switch off your internet.
3. Open the file in Chrome, Edge or Safari, press **Open my Timeline file**, pick a look, hide or rename what you like, press **Save video**.

**On a phone**

1. Open [the web page](https://omarnjadallah.github.io/year-in-trips/), then switch on airplane mode.
2. Pick your file, make the video and save it.
3. Close the page, then go back online.

**Where the Timeline file is**

- **iPhone:** Google Maps, your picture, Settings, Location & Privacy, Export Timeline data.
- **Android:** phone Settings, Location, Location services, Timeline, Export Timeline data.

No Timeline? Press **Type my cities**. `Abu Dhabi x12` adds twelve trips there and back.

The names of these menus change now and then. Delete the exported file when you're done with it.

## Check it yourself

- **Switch off your internet**, as above. Everything still works, because the map and the 7,000 cities are inside the page.
- **Watch the network.** In Chrome press F12, choose Network, then make a video. Nothing is sent.
- **Read it.** It's one file, not squeezed together. Near the top, the line `Content-Security-Policy ... connect-src 'none'` tells your browser to refuse every connection the page tries to make.
- **See it tested.** On [every change](../../actions), GitHub opens the page in Chrome with no network, makes a video in each look, then tries to send something out on purpose. It also opens the page from a web address, cuts the network, makes a video, closes the page and looks through the browser's storage for anything left behind. The test fails if the page asks for anything, if the browser lets something through, or if something stays. It also checks that `index.html` is exactly what the source makes.

The exact promise:

- Your Timeline file never leaves your device. There are no accounts, cookies, statistics or saved data, and closing the page forgets everything.
- If you use the web address, GitHub sees that somebody visited, as with any site. It never sees your file. The downloaded copy avoids even that.
- The video shows your cities, months and number of trips. Once you post it, people know those, so hide what you'd rather keep.
- A browser extension that may read every page could read this one too. That's between you and the extension.

## What the video shows

Cities and countries, never a home or a street. Each stop is drawn at the middle of its city, not where you were.

There's no AI in it. Finding trips is sums over places and dates:

- a stop is a city you flew to, or drove to and stayed about a night (three hours if it's another country);
- places within 60 km of each other count as one, so a day around town isn't a trip;
- if Timeline missed the journey and the cities are far apart, it counts as a flight;
- changing planes counts as a stop, and you can hide it.

It gets things wrong when Timeline did. That's what Hide, rename and the Flight / Road / Train / Boat button are for.

## What has been tested

Chrome, with made-up files in the Android, iPhone and older Google Takeout layouts. The layouts come from other people's documentation, because Google doesn't publish one. Safari, Firefox and real phones haven't been tried yet. If your file isn't read, open an issue and say which phone it is. **Don't attach the file.**

## Change it

```
npm install
npm run build      # src/ and data/ into index.html
npm test           # finding the trips, and the promise
npm run test:browser   # the same in Chrome, needs Chrome installed
npm run examples   # the made-up files in examples/
```

`src/parse.js` reads the file, `src/trips.js` finds the trips, `src/film.js` draws, `src/record.js` makes the MP4.

## Thanks

Map and cities: [Natural Earth](https://www.naturalearthdata.com), public domain, with a few places added by hand. Borders are drawn as that map has them. MP4 writing: [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) by Vanilagy, MIT; its licence is in `THIRD_PARTY.md`.

MIT licence.
