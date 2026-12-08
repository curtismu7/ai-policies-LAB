import { mockConsumer } from './consumer.js';
import { MOCK_TABLE } from './mockTable.js';

// Only this static table path is exported. Re-exporting a builder as mockRuns would make the CLI call it with no table.
const mockRuns = Object.keys(MOCK_TABLE.verticals).flatMap((vertical) => ['allowed', 'hold', 'refused'].map((id) => {
  const r = mockConsumer({ id, table: MOCK_TABLE, vertical });
  return { useCase: `consumer-${id}`, params: { vertical }, hops: r.hops, reply: r.text, outcome: r.outcome };
}));
export { mockRuns };
export default mockRuns;
