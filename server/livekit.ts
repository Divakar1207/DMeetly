import {
  AccessToken,
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
  RoomServiceClient,
  S3Upload,
  WebhookReceiver,
} from 'livekit-server-sdk';

export interface LiveKitConfigState {
  configured: boolean;
  publicUrl: string | null;
  internalUrl: string | null;
}

function isPlaceholder(val: string | undefined): boolean {
  if (!val) return true;
  const trimmed = val.trim();
  return trimmed.length === 0 || trimmed.includes('<REPLACE_WITH') || trimmed.includes('<YOUR_');
}

export function getLiveKitConfig(): LiveKitConfigState {
  const publicUrl = process.env.LIVEKIT_URL?.trim() || '';
  const internalUrl = process.env.LIVEKIT_INTERNAL_URL?.trim() || publicUrl;
  const apiKey = process.env.LIVEKIT_API_KEY?.trim() || '';
  const apiSecret = process.env.LIVEKIT_API_SECRET?.trim() || '';

  if (publicUrl.includes('.livekit.cloud') || internalUrl.includes('.livekit.cloud')) {
    throw new Error('Third-party LiveKit Cloud URLs are forbidden; configure self-hosted LiveKit SFU only.');
  }

  const configured =
    !isPlaceholder(publicUrl) &&
    !isPlaceholder(apiKey) &&
    !isPlaceholder(apiSecret);

  return {
    configured,
    publicUrl: configured ? publicUrl : null,
    internalUrl: configured ? internalUrl : null,
  };
}

export async function mintLiveKitParticipantToken(params: {
  roomName: string;
  identity: string;
  name: string;
  isHost: boolean;
}): Promise<string | null> {
  const config = getLiveKitConfig();
  if (!config.configured) {
    return null;
  }

  const token = new AccessToken(
    process.env.LIVEKIT_API_KEY!,
    process.env.LIVEKIT_API_SECRET!,
    {
      identity: params.identity,
      name: params.name,
      ttl: '2h',
    },
  );

  token.addGrant({
    room: params.roomName,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    roomAdmin: params.isHost,
    roomRecord: params.isHost,
  });

  return token.toJwt();
}

export async function startLiveKitCompositeEgress(params: {
  roomName: string;
  objectKey: string;
}): Promise<{ egressId: string } | null> {
  const config = getLiveKitConfig();
  if (!config.configured || !config.internalUrl) {
    return null;
  }

  const egressClient = new EgressClient(
    config.internalUrl,
    process.env.LIVEKIT_API_KEY!,
    process.env.LIVEKIT_API_SECRET!,
  );

  const s3Output = new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath: params.objectKey,
    output: {
      case: 's3',
      value: new S3Upload({
        accessKey: process.env.MINIO_ROOT_USER || '',
        secret: process.env.MINIO_ROOT_PASSWORD || '',
        bucket: process.env.MINIO_BUCKET || 'meridian-recordings',
        endpoint: `http://${process.env.MINIO_ENDPOINT || 'minio'}:${process.env.MINIO_PORT || '9000'}`,
        forcePathStyle: true,
      }),
    },
  });

  const info = await egressClient.startRoomCompositeEgress(
    params.roomName,
    { file: s3Output },
    { layout: 'grid' },
  );

  return { egressId: info.egressId };
}

export async function stopLiveKitEgress(egressId: string): Promise<void> {
  const config = getLiveKitConfig();
  if (!config.configured || !config.internalUrl) {
    return;
  }

  const egressClient = new EgressClient(
    config.internalUrl,
    process.env.LIVEKIT_API_KEY!,
    process.env.LIVEKIT_API_SECRET!,
  );
  await egressClient.stopEgress(egressId);
}

export async function muteLiveKitParticipant(
  roomName: string,
  identity: string,
  muted: boolean,
): Promise<void> {
  const config = getLiveKitConfig();
  if (!config.configured || !config.internalUrl) return;
  const roomService = new RoomServiceClient(
    config.internalUrl,
    process.env.LIVEKIT_API_KEY!,
    process.env.LIVEKIT_API_SECRET!,
  );
  const participant = await roomService.getParticipant(roomName, identity);
  for (const track of participant.tracks) {
    if (track.type === 0 /* AUDIO */) {
      await roomService.mutePublishedTrack(roomName, identity, track.sid, muted);
    }
  }
}

export async function removeLiveKitParticipant(
  roomName: string,
  identity: string,
): Promise<void> {
  const config = getLiveKitConfig();
  if (!config.configured || !config.internalUrl) return;
  const roomService = new RoomServiceClient(
    config.internalUrl,
    process.env.LIVEKIT_API_KEY!,
    process.env.LIVEKIT_API_SECRET!,
  );
  await roomService.removeParticipant(roomName, identity);
}

export async function verifyAndDecodeLiveKitWebhook(rawBody: string, authHeader: string) {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_WEBHOOK_SECRET || process.env.LIVEKIT_API_SECRET;
  if (!apiKey || !apiSecret || isPlaceholder(apiKey) || isPlaceholder(apiSecret)) {
    throw new Error('LiveKit webhook credentials are not configured');
  }
  const receiver = new WebhookReceiver(apiKey, apiSecret);
  return receiver.receive(rawBody, authHeader);
}
