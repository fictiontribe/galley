import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createBucketStore } from "../../src/media-storage/bucket-store";
import { refusal, StoreError, type MediaStoreAbilities, type StoreName } from "../../src/media-storage/store";
import { setCatalogForTests, speak, withLanguage } from "../../src/messages/language";
import { englishOf } from "../../src/messages/said";
import { startFakeS3, type FakeS3 } from "./fakes/s3";

const IMAGES: StoreName = { service: "named", name: "Cloudflare Images" };
const store = (name: StoreName, accepts: MediaStoreAbilities["accepts"]) => ({ name, abilities: { accepts, naming: "service", address: "variant", canList: true, knowsDimensions: true } as const });
const images = (accepts: MediaStoreAbilities["accepts"]) => store(IMAGES, accepts);

afterEach(() => setCatalogForTests("ru", null));

describe("why a store won't take a file", () => {
  it("writes a large size limit as main did, with its thousands grouped", () => {
    const said = refusal(images({ types: "any", maxBytes: 10_000_000, maxSide: 12_000 }), { type: "image/png", size: 10, width: 12_001, height: 10 });

    expect(englishOf(said!)).toBe("Cloudflare Images takes pictures up to 12,000 pixels on a side.");
  });

  it("names the kinds of picture it takes as the language lists them", () => {
    const store = images({ types: ["image/png", "image/jpeg", "image/webp"], maxBytes: 10_000_000 });
    const file = { type: "image/gif", size: 10 };

    expect(englishOf(refusal(store, file)!)).toBe("Cloudflare Images takes only pictures (PNG, JPG or WebP).");
    expect(withLanguage({ language: "zh-Hans", installDefault: null }, () => speak(refusal(store, file)!))).toBe("Cloudflare Images takes only pictures (PNG、JPG 或 WebP).");
  });

  it("names a store that isn't a product in words of the sentence's own", () => {
    const accepts = { types: ["image/png"], maxBytes: 10 * 1024 * 1024 };
    const pdf = { type: "application/pdf", size: 10 };

    expect(englishOf(refusal(images(accepts), pdf)!)).toBe("Cloudflare Images takes only pictures (PNG).");
    expect(englishOf(refusal(store({ service: "compatible" }, accepts), pdf)!)).toBe("S3-compatible storage takes only pictures (PNG).");
    expect(englishOf(refusal(store({ service: "unknown" }, accepts), pdf)!)).toBe("The storage service takes only pictures (PNG).");
    expect(englishOf(refusal(store({ service: "unknown" }, { types: "any", maxBytes: 9.5 * 1024 * 1024 }), { type: "image/png", size: 10 * 1024 * 1024 })!)).toBe("The storage service takes files up to 9.5 MB.");
  });

  it("lets a translation write each case as a whole sentence, with the language's numbers", () => {
    setCatalogForTests("ru", {
      l74xpex1: "{service, select, compatible {S3-совместимое хранилище принимает файлы до {megabytes, number} МБ.} unknown {Служба хранения принимает файлы до {megabytes, number} МБ.} other {{name} принимает файлы до {megabytes, number} МБ.}}",
    });
    const big = { type: "image/png", size: 10 * 1024 * 1024 };
    const limit = { types: "any" as const, maxBytes: 9.5 * 1024 * 1024 };

    withLanguage({ language: "ru", installDefault: null }, () => {
      expect(speak(refusal(store({ service: "unknown" }, limit), big)!)).toBe("Служба хранения принимает файлы до 9,5 МБ.");
      expect(speak(refusal(store({ service: "compatible" }, limit), big)!)).toBe("S3-совместимое хранилище принимает файлы до 9,5 МБ.");
      expect(speak(refusal(images(limit), big)!)).toBe("Cloudflare Images принимает файлы до 9,5 МБ.");
    });
  });
});

describe("a bucket's refusals", () => {
  let fake: FakeS3;

  beforeAll(async () => {
    fake = await startFakeS3();
    fake.addBucket("media", { region: "auto" });
  });
  afterAll(() => fake.close());

  const unknownKey = async (connector: string) => {
    const bucket = createBucketStore({ config: { connector, bucket: "media", endpoint: fake.endpoint, pathStyle: true, publicUrl: fake.publicUrl("media") }, credentials: { accessKeyId: "AKIANOBODYKNOWS00001", secretAccessKey: "x".repeat(40) } });
    const error = await bucket.reach().then(() => null, (thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(StoreError);
    return error as StoreError;
  };

  it("names the service at the start of a sentence, a product or not", async () => {
    expect((await unknownKey("r2")).message).toBe("Cloudflare R2 doesn't know that Access Key ID. Copy it again from where the key was made, or make a new key.");
    expect((await unknownKey("s3-compatible")).message).toBe("S3-compatible storage doesn't know that Access Key ID. Copy it again from where the key was made, or make a new key.");
    expect((await unknownKey("somewhere-else")).message).toBe("The storage service doesn't know that Access Key ID. Copy it again from where the key was made, or make a new key.");
  });

  it("says it in the reader's language", async () => {
    setCatalogForTests("ru", {
      txdw7jhg: "{service, select, compatible {S3-совместимое хранилище не знает этот Access Key ID.} unknown {Служба хранения не знает этот Access Key ID.} other {{name} не знает этот Access Key ID.}}",
    });
    const said = (await unknownKey("somewhere-else")).said;

    expect(withLanguage({ language: "ru", installDefault: null }, () => speak(said))).toBe("Служба хранения не знает этот Access Key ID.");
  });
});
