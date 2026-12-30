import {genreLabel, hasBillData, listenedGenres, onTheBillItems} from './onTheBill';
import {upcomingConcerts} from '../../concerts/store';
import {emptyCache} from '../../concerts/types';
import {localDayKey} from '../../utils';

/** A local day `offset` days from today, so the fixture never drifts into the past. */
function day(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return localDayKey(date);
}

function show(id, offset, artistIds, otherPerformers, extra = {}) {
  return Object.assign({
    artistIds, city: 'New York', date: day(offset), id, name: `Show ${id}`, otherPerformers,
    region: 'NY', venue: `Venue ${id}`,
  }, extra);
}

const library = {
  artists: {
    big: {id: 'big', name: 'Big Thief', trackIds: ['t1', 't2']},
    small: {id: 'small', name: 'Quiet One', trackIds: ['t3']},
  },
  genres: {g1: {name: 'Indie Rock'}, g2: {name: 'Jazz'}},
  tracks: {
    t1: {genreIds: ['g1'], id: 't1', playCount: 40},
    t2: {genreIds: ['g1'], id: 't2', playCount: 10},
    t3: {genreIds: ['g2'], id: 't3', playCount: 0},
  },
};

const items = (concerts, options = {}) =>
  onTheBillItems(upcomingConcerts(Object.assign(emptyCache(), {concerts})), library, Object.assign({count: 10}, options));

describe('On the bill', () => {
  it('ranks performers by the plays of the library artists they share a bill with', () => {
    const result = items([
      show('soon', 1, ['small'], [{genres: [], name: 'Small Opener'}]),
      show('later', 5, ['big'], [{genres: ['indie'], name: 'Big Opener'}], {url: 'https://tix'}),
    ]);
    expect(result.map((i) => i.title)).toStrictEqual(['Big Opener', 'Small Opener']);
    expect(result[0].url).toBe('https://tix');
    expect(result[0].badge).toBe('Indie');
    expect(result[0].album).toBeUndefined();
    expect(result[0].artist).toMatch(/^with Big Thief · .+ · Venue later$/);
  });

  it('lists each performer once, with their next show', () => {
    const result = items([
      show('far', 20, ['big'], [{genres: [], name: 'Touring Band'}]),
      show('near', 2, ['big'], [{genres: [], name: 'touring band'}]),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].artist).toMatch(/Venue near$/);
  });

  it('ignores shows that have already happened', () => {
    expect(items([show('past', -3, ['big'], [{genres: [], name: 'Gone'}])])).toStrictEqual([]);
  });

  it('honours the count and the genre filter', () => {
    const concerts = [show('a', 1, ['big'], [
      {genres: ['indie'], name: 'Indie Act'}, {genres: ['metal'], name: 'Metal Act'}, {genres: [], name: 'Unknown'},
    ])];
    expect(items(concerts, {count: 1})).toHaveLength(1);
    expect(items(concerts, {genres: listenedGenres(library)}).map((i) => i.title)).toStrictEqual(['Indie Act']);
  });

  it('knows when the cache predates otherPerformers', () => {
    expect(hasBillData([show('old', 1, ['big'], undefined)])).toBe(false);
    expect(hasBillData([show('new', 1, ['big'], [])])).toBe(true);
    expect(items([show('old', 1, ['big'], undefined)])).toStrictEqual([]);
  });

  it('reads only played genres and labels JamBase slugs', () => {
    expect(listenedGenres(library)).toStrictEqual(['Indie Rock']);
    expect(genreLabel('hip-hop-rap')).toBe('Hip Hop Rap');
  });
});
