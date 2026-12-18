import { CommandsBase } from './CommandsBase';
import { PacketFlags } from '../../enums/PacketFlags';
import { AgentThrottleMessage } from '../messages/AgentThrottle';
import type { IThrottleShares } from '../interfaces/IThrottleShares';
import { DEFAULT_THROTTLE_SHARES } from '../interfaces/IThrottleShares';

export class NetworkCommands extends CommandsBase
{
    private throttleGenCounter = 0;

    /**
     * Ask the sim for `total` bits per second, split between its channels by `shares`
     * (scaled to add up to 1; DEFAULT_THROTTLE_SHARES when left out).
     */
    public async setBandwidth(total: number, shares: IThrottleShares = DEFAULT_THROTTLE_SHARES): Promise<void>
    {
        const agentThrottle: AgentThrottleMessage = new AgentThrottleMessage();
        agentThrottle.AgentData = {
            AgentID: this.agent.agentID,
            SessionID: this.circuit.sessionID,
            CircuitCode: this.circuit.circuitCode
        };

        const throttleData = Buffer.allocUnsafe(28);
        let pos = 0;

        const sum = shares.resend + shares.land + shares.wind + shares.cloud + shares.task + shares.texture + shares.asset;
        const scale = sum > 0 ? total / sum : 0;
        const resendThrottle = shares.resend * scale;
        const landThrottle = shares.land * scale;
        const windThrottle = shares.wind * scale;
        const cloudThrottle = shares.cloud * scale;
        const taskThrottle = shares.task * scale;
        const textureThrottle = shares.texture * scale;
        const assetThrottle = shares.asset * scale;


        throttleData.writeFloatLE(resendThrottle, pos);
        pos += 4;
        throttleData.writeFloatLE(landThrottle, pos);
        pos += 4;
        throttleData.writeFloatLE(windThrottle, pos);
        pos += 4;
        throttleData.writeFloatLE(cloudThrottle, pos);
        pos += 4;
        throttleData.writeFloatLE(taskThrottle, pos);
        pos += 4;
        throttleData.writeFloatLE(textureThrottle, pos);
        pos += 4;
        throttleData.writeFloatLE(assetThrottle, pos);

        agentThrottle.Throttle = {
            GenCounter: this.throttleGenCounter++,
            Throttles: throttleData
        };
        const sequenceNo = this.circuit.sendMessage(agentThrottle, PacketFlags.Reliable);
        return this.circuit.waitForAck(sequenceNo, 10000);
    }
}
