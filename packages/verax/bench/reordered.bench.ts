import { type Bench, wide } from './inputs.js';

const bench: Bench = ({ enums, int, object, string }) => [
  object('Wide', {
    age: int(),
    city: string(),
    country: string(),
    email: string(),
    first: string(),
    last: string(),
    phone: string(),
    street: string(),
    tier: enums('Tier', ['GOLD', 'SILVER']),
    zip: string(),
  }),
  wide('00001'),
  wide(1),
];

export default bench;
