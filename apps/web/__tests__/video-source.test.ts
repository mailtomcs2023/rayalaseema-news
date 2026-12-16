import { describe, expect, test } from "bun:test";
import { videoSource } from "../src/lib/video-source";

describe("videoSource", () => {
  test("uses the stored ID when there is one", () => {
    const v = videoSource({ payload: { videoId: "abcdefghijk", videoUrl: "https://youtu.be/zzzzzzzzzzz" } });
    expect(v.videoId).toBe("abcdefghijk");
  });

  test("finds the ID in the link the editor saved", () => {
    for (const videoUrl of [
      "https://youtube.com/shorts/EQcHFyTNRLE?si=abc",
      "https://youtu.be/EQcHFyTNRLE?si=abc",
      "https://www.youtube.com/watch?v=EQcHFyTNRLE&t=5s",
    ]) {
      expect(videoSource({ payload: { videoUrl } }).videoId).toBe("EQcHFyTNRLE");
    }
  });

  test("plays a clip from our own media store", () => {
    const videoUrl = "https://media.rayalaseemanews.com/rsn-media/videos/1790937631501-8vtjewmp.mp4";
    expect(videoSource({ payload: { videoUrl } })).toMatchObject({ videoId: null, fileUrl: videoUrl });
  });

  test("does not treat a web page as a video file", () => {
    expect(videoSource({ payload: { videoUrl: "https://example.com/watch/123" } })).toMatchObject({ videoId: null, fileUrl: null });
  });

  test("a video with no words stays out of search", () => {
    const payload = { videoUrl: "https://youtu.be/EQcHFyTNRLE" };
    expect(videoSource({ body: "", summary: null, payload }).indexable).toBe(false);
    expect(videoSource({ body: "కథనం", payload }).indexable).toBe(true);
    expect(videoSource({ body: "", payload: { ...payload, transcript: "మాటలు" } }).indexable).toBe(true);
  });

  test("shows a story typed into the summary box, without the channel links", () => {
    const v = videoSource({ body: " ", summary: "కడపలో తనిఖీలు.\n\nపూర్తి వార్తల కోసం: https://rayalaseemanews.com\n#TeluguNews", payload: {} });
    expect(v.text).toBe("కడపలో తనిఖీలు.");
    expect(v.indexable).toBe(true);
  });

  test("survives a row with no payload", () => {
    expect(videoSource({ payload: null })).toMatchObject({ videoId: null, fileUrl: null, text: "", indexable: false });
  });
});
