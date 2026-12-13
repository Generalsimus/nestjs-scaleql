import { Script } from './script.js';

// A queue is a list: the total weight of its requests, the id of the batch, the
// time it started, and then the requests.
const TAKE_FUNCTION = `
local function take()
  local requests = redis.call('LRANGE', KEYS[1], 3, -1)
  redis.call('DEL', KEYS[1])
  return requests
end
`;

const NOW_FUNCTION = `
local function now(time)
  return time[1] * 1000 + math.floor(time[2] / 1000)
end
`;

/**
 * Adds requests and takes the batches that are full, in one step, so two servers
 * can never run the same request. A request that doesn't fit any more starts the
 * next batch.
 *
 * Args: maxBatchWeight, milliseconds to keep the queue, and then the weight and
 * the text of each request. Returns the full batches, the id of the batch where
 * the last request waits (or nothing), and 1 when this call started it.
 */
export const ENQUEUE = new Script(`
${TAKE_FUNCTION}
${NOW_FUNCTION}
local maxWeight = tonumber(ARGV[1])
local head = redis.call('LRANGE', KEYS[1], 0, 1)
local batchId = head[2]
local totalWeight = tonumber(head[1] or 0)
local added = {}
local fullBatches = {}

local function finishBatch()
  local requests = batchId and take() or {}
  for _, request in ipairs(added) do table.insert(requests, request) end
  table.insert(fullBatches, requests)
  batchId = nil
  totalWeight = 0
  added = {}
end

for index = 3, #ARGV, 2 do
  local weight = tonumber(ARGV[index])
  if totalWeight > 0 and totalWeight + weight > maxWeight then finishBatch() end
  table.insert(added, ARGV[index + 1])
  totalWeight = totalWeight + weight
  if totalWeight >= maxWeight then finishBatch() end
end

if #added == 0 then return {fullBatches, '', 0} end
if batchId then
  redis.call('LSET', KEYS[1], 0, totalWeight)
  redis.call('RPUSH', KEYS[1], unpack(added))
  return {fullBatches, batchId, 0}
end

local time = redis.call('TIME')
batchId = time[1] .. '.' .. time[2]
local startedAt = string.format('%.0f', now(time))
redis.call('RPUSH', KEYS[1], totalWeight, batchId, startedAt, unpack(added))
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return {fullBatches, batchId, 1}
`);

/**
 * Takes the waiting batch when it is the one with this id, or when its time is
 * up. A timer can be late, and must not take a batch that has just started.
 *
 * Args: id of the batch, maxWaitMs. Returns the requests, and how many
 * milliseconds a batch that was left there still has.
 */
export const TAKE = new Script(`
${TAKE_FUNCTION}
${NOW_FUNCTION}
local head = redis.call('LRANGE', KEYS[1], 1, 2)
if #head == 0 then return {{}, 0} end

local maxWaitMs = tonumber(ARGV[2])
local waitedMs = now(redis.call('TIME')) - tonumber(head[2])
-- Less than 0 when the clock was changed.
if head[1] == ARGV[1] or waitedMs < 0 or waitedMs >= maxWaitMs then
  return {take(), 0}
end
return {{}, maxWaitMs - waitedMs}
`);

/** Adds a message for a server. Args: message, milliseconds to keep it. */
export const REPLY = new Script(`
redis.call('RPUSH', KEYS[1], ARGV[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1
`);
