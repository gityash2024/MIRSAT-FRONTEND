import { useState } from "react";
import PropTypes from "prop-types";
import { Download, FileText, Paperclip } from "lucide-react";
import toast from "react-hot-toast";
import {
  maintenanceService as service,
  maintenanceError,
} from "../../services/maintenance.service";
import {
  Button,
  Modal,
  Actions,
  Panel,
  Muted,
  ResourceState,
  Preview,
  formatFileSize,
  useResource,
  useCopy,
} from "./shared";
export default function StockEvidence({ id, kind = "movements", inline = false, count = 0 }) {
  const m = useCopy();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const resource = useResource(`/warehouse/${kind}/${id}/attachments`, {}, open || (inline && count > 0));
  const entries = resource.data?.data || [];
  const list = count === 0 && inline ? <Muted>{m("No attachments")}</Muted> : (
    <ResourceState resource={resource} empty={!entries.length}>
      {entries.map((entry) => {
        const path = `/warehouse/${kind}/${id}/attachments/${entry._id}/file`;
        return (
          <Panel key={entry._id} style={{ padding: 8, marginBlockEnd: 8 }}>
            <Actions style={{ justifyContent: "space-between" }}>
              <Actions><FileText size={16} /><strong>{entry.file.filename}</strong><Muted>{formatFileSize(entry.file.size)}</Muted></Actions>
              <Actions>
                {["application/pdf", "image/jpeg", "image/png"].includes(entry.file.contentType) && (
                  <Button type="button" onClick={() => setPreview({ path: path + "?preview=true", title: entry.file.filename })}>{m("View")}</Button>
                )}
                <Button type="button" style={{ minHeight: 32, padding: "4px 10px" }}
                  onClick={() => service.download(path, entry.file.filename).catch((error) => toast.error(maintenanceError(error)))}>
                  <Download />{m("Download")}
                </Button>
              </Actions>
            </Actions>
          </Panel>
        );
      })}
    </ResourceState>
  );
  return (
    <>
      {inline ? <section><h3>{m("Attachments")} ({count})</h3>{list}</section> : (
        <>
          <Button type="button" aria-label={`${m("Attachments")} ${id.slice(-8)}`} onClick={() => setOpen(true)}>
            <Paperclip size={16} />{m("Attachments")}
          </Button>
          {open && <Modal title={m("Attachments")} onClose={() => setOpen(false)}>{list}</Modal>}
        </>
      )}
      {preview && <Preview {...preview} onClose={() => setPreview(null)} />}
    </>
  );
}
StockEvidence.propTypes = {
  id: PropTypes.string.isRequired,
  kind: PropTypes.oneOf(["movements", "adjustments"]),
  inline: PropTypes.bool,
  count: PropTypes.number,
};
