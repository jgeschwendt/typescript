import { type Bench, item, order } from './inputs.js';

const bench: Bench = ({ enums, float, id, int, list, nullable, object, optional, string }) => [
  object('Order', {
    customer: object('Customer', { id: id(), name: string() }),
    id: id(),
    items: list(
      object('Item', {
        discount: nullable(float()),
        note: optional(string()),
        price: float(),
        quantity: int(),
        sku: id(),
        status: enums('Status', ['BACKORDER', 'IN_STOCK']),
      }),
    ),
    placedAt: string(),
  }),
  order(),
  order({ ...item(19), status: 'GONE' }),
];

export default bench;
