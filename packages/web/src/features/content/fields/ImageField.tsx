import { useState, type DragEvent } from "react";
import { isOfficeFile } from "@galley/core/office-files";
import type { Field } from "@galley/core/types";
import { useIntl } from "react-intl";
import { errorShape, rawFileUrl } from "@/lib/api";
import { notify } from "@/lib/stores/toasts";
import { Button, Icon, Input, Spinner, cx } from "@/ui";
import { thumbnailSource } from "@/features/media/mediaPaths";
import { mediaFiles, uploadFile } from "@/features/media/useUploads";
import { useForm } from "../form/context";
import { asText, useBinding } from "./binding";
import { type FieldProps } from "./common";
import { FieldShell } from "./FieldShell";
import { StringField } from "./TextFields";

export interface ImageFieldProps extends FieldProps {
  /** The sibling "…Alt" field, edited right under the image. */
  altField?: Field;
}

/** `image`: a thumbnail, Choose / Remove, drop a file to upload it and use it. */
export function ImageField({ field, path, showKey, altField }: ImageFieldProps) {
  const intl = useIntl();
  const { siteId, media, pickImage } = useForm();
  const { value, change: type, commit, focus } = useBinding(field, path);
  const { change } = useBinding(field, path, true);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [broken, setBroken] = useState<string | null>(null);
  const url = asText(value);
  const src = url ? thumbnailSource(url, media, (repoPath) => rawFileUrl(siteId, repoPath)) : null;

  const choose = async () => {
    const picked = await pickImage(url);
    if (picked) change(picked);
  };

  const onDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    const [file] = mediaFiles(event.dataTransfer.files);
    if (!file) return;
    if (isOfficeFile(file.name)) {
      notify({
        tone: "danger",
        // i18n: Toast title when a Word, Excel or PowerPoint file is dropped on an image field.
        title: intl.formatMessage({ id: "ji61ovf9", defaultMessage: "That file isn’t an image" }),
        // i18n: Toast body under “That file isn’t an image”. Media is the screen of the site's images and files.
        body: intl.formatMessage({ id: "ksbu7qpk", defaultMessage: "Nothing was changed. Use a picture here, or add the file in Media and link to it." }),
      });
      return;
    }
    setUploading(true);
    try {
      const item = await uploadFile(siteId, file);
      change(item.url);
      notify({
        tone: "success",
        // i18n: Toast title after a file dropped on an image field was uploaded and used.
        title: intl.formatMessage({ id: "rda06kwd", defaultMessage: "Image added" }),
        // i18n: Toast body after a file dropped on an image field was uploaded. Media is the screen of the site's images and files. {name} is the file's name; {field} is the field's name from the site's config, in lower case.
        body: intl.formatMessage({ id: "g0lzkxmj", defaultMessage: "“{name}” is in media and set as {field}." }, { name: item.name, field: field.label.toLowerCase() }),
      });
    } catch (error) {
      const shape = errorShape(error);
      notify({ tone: "danger", title: /* i18n: Toast title when a file dropped on an image field couldn't be uploaded; the server's reason follows. */ intl.formatMessage({ id: "vaul6ef4", defaultMessage: "Couldn’t add that image" }), body: shape.message, detail: shape.detail });
    } finally {
      setUploading(false);
    }
  };

  const parentPath = path.slice(0, -1);
  return (
    <div className="app-image-group">
      <FieldShell field={field} path={path} showKey={showKey} group>
        <div
          className={cx("app-image", over && "app-image--over")}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => void onDrop(event)}
        >
          <div className="app-image__thumb" aria-hidden={src ? undefined : true}>
            {uploading ? (
              <Spinner label={/* i18n: Screen reader text of the spinner on an image field while a dropped file uploads. */ intl.formatMessage({ id: "pp66b8o2", defaultMessage: "Uploading" })} />
            ) : src && broken !== src ? (
              <img src={src} alt="" loading="lazy" onError={() => setBroken(src)} />
            ) : (
              <Icon name="image" size={20} />
            )}
          </div>
          <div className="app-image__side">
            <Input
              size="sm"
              mono
              // i18n: Screen reader name of the box with an image field's path. {label} is the field's name from the site's config.
              aria-label={intl.formatMessage({ id: "gs9bgj1g", defaultMessage: "{label} address" }, { label: field.label })}
              value={url}
              /* i18n-ignore: a sample image path */
              placeholder="/images/…"
              onChange={(event) => type(event.target.value)}
              onBlur={commit}
              onFocus={focus}
            />
            <div className="app-image__actions">
              <Button size="sm" variant="secondary" onClick={() => void choose()}>
                {url
                  ? /* i18n: Button on an image field that has an image: pick another from Media. Short. */ intl.formatMessage({ id: "tzsmw84a", defaultMessage: "Change…" })
                  : /* i18n: Button on an empty image field: pick one from Media. Short. */ intl.formatMessage({ id: "n71ysky7", defaultMessage: "Choose…" })}
              </Button>
              {url ? (
                <Button size="sm" variant="quiet" onClick={() => change(undefined)}>
                  {/* i18n: Button on an image field: clear it. Short. */ intl.formatMessage({ id: "cyyb65xj", defaultMessage: "Remove" })}
                </Button>
              ) : null}
              <span className="g-hint app-image__drop">{/* i18n: Beside the Choose… (or Change…) button of an image field. */ intl.formatMessage({ id: "hmoidy6s", defaultMessage: "or drop a file here" })}</span>
            </div>
          </div>
        </div>
      </FieldShell>
      {altField ? <StringField field={altField} path={[...parentPath, altField.key]} /> : null}
    </div>
  );
}
