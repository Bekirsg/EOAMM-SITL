/**
 * rosbridge.ts — Low-level roslibjs WebSocket wrapper for EOAMM-SITL.
 *
 * Manages the ROSLIB.Ros connection with:
 *   - Auto-reconnect with exponential backoff (max 30s per spec Section 13)
 *   - Connection status tracking
 *   - Topic subscribe/advertise/publish helpers
 */

import ROSLIB from 'roslib'
import { useRosStore } from '@/store/rosStore'

// ── Singleton ROS Connection ──────────────────────────────────────────────

let rosInstance: ROSLIB.Ros | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let reconnectDelay = 1000  // ms, starts at 1s, doubles to 30s max

const MAX_RECONNECT_DELAY_MS = 30000

/**
 * Initialize or return the singleton ROSLIB.Ros instance.
 * Attaches connection/error/close handlers for status tracking.
 */
export function getRos(url?: string): ROSLIB.Ros {
  const storeUrl = useRosStore.getState().rosBridgeUrl
  const wsUrl = url ?? storeUrl

  if (rosInstance !== null) return rosInstance

  rosInstance = new ROSLIB.Ros({ url: wsUrl })

  rosInstance.on('connection', () => {
    console.info('[rosbridge] Connected to', wsUrl)
    useRosStore.getState().setConnectionStatus('connected')
    reconnectDelay = 1000  // reset backoff on success
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
  })

  rosInstance.on('error', (err: unknown) => {
    console.error('[rosbridge] Error:', err)
    useRosStore.getState().setConnectionStatus('reconnecting')
    scheduleReconnect(wsUrl)
  })

  rosInstance.on('close', () => {
    console.warn('[rosbridge] Connection closed')
    useRosStore.getState().setConnectionStatus('disconnected')
    scheduleReconnect(wsUrl)
  })

  return rosInstance
}

function scheduleReconnect(url: string): void {
  if (reconnectTimer !== null) return  // already scheduled

  console.info(`[rosbridge] Reconnecting in ${reconnectDelay}ms...`)
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    rosInstance = null  // force new instance
    getRos(url)
  }, reconnectDelay)

  reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY_MS)
}

/**
 * Disconnect and clean up the ROS connection.
 */
export function disconnectRos(): void {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
  if (rosInstance !== null) {
    rosInstance.close()
    rosInstance = null
  }
  useRosStore.getState().setConnectionStatus('disconnected')
}

// ── Topic Subscribe Helper ────────────────────────────────────────────────

/**
 * Subscribe to a ROS topic.
 *
 * @param topicName  Full topic name (e.g. '/joint_states')
 * @param messageType  ROS message type string (e.g. 'sensor_msgs/JointState')
 * @param callback   Function called on each message
 * @param throttleRate  Rate limit in ms (0 = no limit)
 * @returns ROSLIB.Topic instance (call .unsubscribe() to clean up)
 */
export function subscribeTopic<T>(
  topicName: string,
  messageType: string,
  callback: (msg: T) => void,
  throttleRate: number = 0,
): ROSLIB.Topic {
  const ros = getRos()
  const topic = new ROSLIB.Topic({
    ros,
    name: topicName,
    messageType,
    throttle_rate: throttleRate,
    queue_length: 1,
  })
  topic.subscribe((msg: ROSLIB.Message) => {
    callback(msg as unknown as T)
  })
  return topic
}

// ── Topic Publish Helper ──────────────────────────────────────────────────

/**
 * Advertise and return a publisher to a ROS topic.
 */
export function advertiseTopic(
  topicName: string,
  messageType: string,
): ROSLIB.Topic {
  const ros = getRos()
  const topic = new ROSLIB.Topic({
    ros,
    name: topicName,
    messageType,
  })
  topic.advertise()
  return topic
}

/**
 * Publish a message to a ROS topic (creates topic if needed).
 */
export function publishMessage(
  topicName: string,
  messageType: string,
  data: Record<string, unknown>,
): void {
  const topic = advertiseTopic(topicName, messageType)
  const msg = new ROSLIB.Message(data)
  topic.publish(msg)
}
