'use strict';
// The one neighbourhood the site is concentrating on first. To move to another
// area, change these values: every page reads them from here.
module.exports = {
  name: 'Bandra',
  city: 'Mumbai',
  lat: 19.0596,
  lng: 72.8295,
  radiusM: 2500,   // places within this distance count towards the goal
  target: 50,      // rated places we want here before opening up the next area
};
