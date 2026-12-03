import { useState } from "react";
import { maintenanceService as service, maintenanceError } from "../../services/maintenance.service";
import { Actions, Button, ErrorBox, FormDialog, Modal, ResourceState, TableWrap, useCopy, useResource } from "./shared";

export default function ManageWarehouseOptions({ title, type, warehouse, onClose, onChanged }) {
  const m = useCopy();
  const location = Boolean(warehouse);
  const path = location ? `/warehouse/warehouses/${warehouse}/locations` : "/warehouse/catalog";
  const resource = useResource(path, location ? { manage: "true" } : {});
  const warehouses = useResource("/warehouse/warehouses", { limit: 100 }, location);
  const warehouseName = warehouses.data?.data?.find((row) => row._id === warehouse)?.name;
  const rows = (location ? resource.data?.data : resource.data?.data?.[type]) || [];
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = (entry) => {
    resource.reload();
    onChanged?.(entry);
  };
  const target = (entry) => location ? `${path}/${entry._id}` : path;
  const identify = (entry) => location ? {} : { type, currentName: entry.name };
  if (action) {
    const { kind, entry } = action;
    return (
      <FormDialog centered title={m(kind === "add" ? "Add" : kind === "edit" ? "Edit" : "Delete") + " · " + m(title)}
        fields={kind === "delete" ? [] : [
          { name: "name", label: "Name", required: true, maxLength: type === "unit" ? 30 : type === "category" ? 100 : 200 },
          ...(type === "unit" ? [
            { name: "abbreviation", label: "Abbreviation", required: true, maxLength: 30 },
            { name: "precision", label: "Decimal Places", required: true, type: "number", min: 0, max: 4, step: 1 },
          ] : []),
        ]}
        initial={entry ? { name: entry.name, abbreviation: entry.abbreviation || "", precision: entry.precision ?? (/^(piece|pcs?)$/i.test(entry.name) ? 0 : 4) } : {}}
        submitLabel={kind === "delete" ? "Delete" : "Save"}
        onClose={() => setAction(null)}
        onSubmit={async (values) => {
          const input = { name: values.name, ...(type === "unit" && { abbreviation: values.abbreviation, precision: values.precision }) };
          const result = kind === "add"
            ? await service.save(path, { ...input, ...(!location && { type }) })
            : await service.save(target(entry), { ...identify(entry), ...(kind === "edit" && input) }, kind === "edit" ? "patch" : "delete");
          changed({ previous: entry?.name, value: result.data?.name, id: result.data?._id, deleted: kind === "delete" });
        }}>
        {kind === "delete" && <p>{entry.name}</p>}
      </FormDialog>
    );
  }
  return (
    <Modal title={m(title)} onClose={onClose} busy={busy} wide>
      <Actions style={{ justifyContent: warehouseName ? "space-between" : "flex-end", marginBottom: 16 }}>
        {warehouseName && <strong>{warehouseName}</strong>}
        <Button $primary type="button" onClick={() => setAction({ kind: "add" })}>{m(location ? "Add Storage Location" : "Add")}</Button>
      </Actions>
      {error && <ErrorBox role="alert">{error}</ErrorBox>}
      <ResourceState resource={resource} empty={rows.length === 0}>
        <TableWrap>
          <table>
            <thead><tr><th>{m("Name")}</th><th>{m("Status")}</th><th>{m("Actions")}</th></tr></thead>
            <tbody>
              {rows.map((entry) => {
                const hasStockHistory = entry.hasStock || entry.hasHistory;
                const locked = location ? hasStockHistory || entry.hasPendingAdjustment : entry.linked;
                const reason = locked && m(location
                  ? hasStockHistory ? "This location has stock or stock movement history" : "Storage location has a pending stock adjustment"
                  : "This entry is linked to existing spare parts.");
                return <tr key={entry._id || entry.name}>
                  <td>{entry.name}{entry.abbreviation && ` (${entry.abbreviation})`}</td>
                  <td>{m(entry.inactive ? "Inactive" : "Active")}</td>
                  <td>
                    <Actions>
                      <Button type="button" disabled={busy} onClick={() => setAction({ kind: "edit", entry })}>{m("Edit")}</Button>
                      <Button type="button" disabled={busy || entry.inactive || entry.hasStock || entry.hasPendingAdjustment}
                        onClick={async () => {
                          setBusy(true);
                          setError("");
                          try {
                            await service.save(target(entry), { ...identify(entry), inactive: true }, "patch");
                            changed({ previous: entry.name, id: entry._id, inactive: true });
                          } catch (err) { setError(maintenanceError(err)); }
                          finally { setBusy(false); }
                        }}>{m("Deactivate")}</Button>
                      <Button type="button" disabled={busy || locked} title={reason || undefined}
                        style={{ color: locked ? "var(--color-text-muted)" : "var(--color-error)" }}
                        onClick={() => setAction({ kind: "delete", entry })}>{m("Delete")}</Button>
                    </Actions>
                    {reason && <small>{reason}</small>}
                    {entry.hasStock && <small>{m("Move all stock before deactivating this location")}</small>}
                  </td>
                </tr>;
              })}
            </tbody>
          </table>
        </TableWrap>
      </ResourceState>
      <Actions style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <Button type="button" onClick={onClose}>{m("Close")}</Button>
      </Actions>
    </Modal>
  );
}
