import test from 'node:test';
import assert from 'node:assert/strict';
import { czechSpoken as s, cardinal } from '../src/czech.js';

const cases = {
  'V roce 1984 žilo ve městě 12 500 lidí, tj. asi o 3 % více.': 'V roce devatenáct set osmdesát čtyři žilo ve městě dvanáct tisíc pět set lidí, to jest asi o tři procent více.',
  'Dne 21. srpna 1968 v 6:30 přijel např. pan Novák.': 'Dne dvacátého prvního srpna devatenáct set šedesát osm v šest třicet přijel například pan Novák.',
  'Karel IV. se narodil 14. května 1316.': 'Karel čtvrtý se narodil čtrnáctého května třináct set šestnáct.',
  'V 19. století': 'V devatenáctém století',
  '3. kapitola': 'třetí kapitola',
  'Kapitola IV': 'Kapitola čtyři',
  'Měřil 3,5 metru.': 'Měřil tři celé pět metru.',
  'Přišel v roce 2005.': 'Přišel v roce dva tisíce pět.',
  'Koupil chleba, mléko atd.': 'Koupil chleba, mléko a tak dále.',
  'Bylo to 2 ženy.': 'Bylo to dvě ženy.',
  'Léta 1914–1918': 'Léta devatenáct set čtrnáct až devatenáct set osmnáct',
  'Dne 1. 5. 1945': 'Dne prvního května devatenáct set čtyřicet pět',
  'Zaplatil 1 250 Kč.': 'Zaplatil tisíc dvě stě padesát korun.',
  'Bylo mu 42.': 'Bylo mu čtyřicet dva.',
  'Obyčejná věta bez čísel.': 'Obyčejná věta bez čísel.',
  'Civil I. Novák': 'Civil první Novák',
};
for (const [a, b] of Object.entries(cases)) test(a, () => assert.equal(s(a), b));
test('large numbers', () => assert.equal(cardinal(2_345_001), 'dva miliony tři sta čtyřicet pět tisíc jedna'));
