import { type Bench, flat, flatSchema } from './inputs.js';

const bench: Bench = (verax) => [flatSchema(verax), flat(1), { ...flat(1), age: 1.5 }];

export default bench;
