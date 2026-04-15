import asyncio, json
import websockets

async def test():
    async with websockets.connect("ws://simulation:9090") as ws:
        msg = {"op": "subscribe", "topic": "/joint_states", "type": "sensor_msgs/msg/JointState"}
        await ws.send(json.dumps(msg))
        for _ in range(3):
            reply = await ws.recv()
            print(reply)

asyncio.run(test())
