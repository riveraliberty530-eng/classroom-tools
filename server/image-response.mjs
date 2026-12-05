// Read JSON or final image SSE events. Partial previews must never settle a paid generation.
const MAX_EVENT = 36 * 1024 * 1024;
export async function readImageResponse(response) {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) return response.json();
  let pending = '', data = [], eventSize = 0, final;
  const decoder = new TextDecoder();
  function line(value) {
    if (value.endsWith('\r')) value = value.slice(0, -1);
    if (value === '') {
      if (data.length) {
        const raw = data.join('\n');
        if (raw !== '[DONE]') {
          const obj = JSON.parse(raw);
          if (obj.type === 'error' || obj.error) throw new Error('image stream returned an error');
          if (obj.type !== 'image_generation.partial_image' &&
              (obj.b64_json || obj.data?.[0]?.b64_json || obj.type === 'image_generation.completed')) final = obj;
        }
      }
      data = []; eventSize = 0;
    } else if (value.startsWith('data:')) {
      const part = value.slice(5).trimStart();
      eventSize += part.length;
      if (eventSize > MAX_EVENT) throw new Error('image stream event too large');
      data.push(part);
    }
  }
  for await (const chunk of response.body) {
    pending += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = pending.indexOf('\n')) !== -1) {
      line(pending.slice(0, end)); pending = pending.slice(end + 1);
    }
    if (pending.length + eventSize > MAX_EVENT) throw new Error('image stream event too large');
  }
  pending += decoder.decode();
  if (pending) line(pending);
  line('');
  if (!final) throw new Error('image stream ended without final image data');
  return final;
}
