import ManageWarehouseOptions from "./ManageWarehouseOptions";
import { readSelectedTimezone } from "../../utils/selectedTimezone";
import { maintenanceTone } from "../../theme/maintenancePalette";
import { useRef, useState } from "react";
import { Link, useParams, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowDown, CheckCircle } from "lucide-react";
import PropTypes from "prop-types";
import styled from "styled-components";
import {
  maintenanceService as service,
  maintenanceError,
  asFormData,
} from "../../services/maintenance.service";
import {
  Page,
  Back,
  Header,
  Panel,
  Grid,
  FormGrid,
  Field,
  Actions,
  Button,
  ErrorBox,
  Definition,
  Badge,
  Muted,
  ResourceState,
  Modal,
  formatDate,
  FileDrop,
  useCopy,
  useMaintenanceAccess,
  useResource,
  optionsFrom,
  canManageMaintenance,
} from "./shared";
const labels = {
  receipt: "Receive Stock",
  reserve: "Reserve Stock",
  release: "Release Reservation",
  issue: "Issue Reserved Stock",
  return: "Return Unused Stock",
  transfer: "Transfer Stock",
  adjustment: "Stock Adjustment",
};
const detailHeadings = {
  receipt: "Receive Stock Details",
  reserve: "Reserve Stock Details",
  release: "Release Reservation Details",
  issue: "Issue Reserved Stock Details",
  return: "Return Unused Stock Details",
  transfer: "Transfer Stock Details",
  adjustment: "Stock Adjustment Details",
};
const quantityLabels = {
  receipt: "Quantity Received",
  reserve: "Quantity to Reserve",
  release: "Quantity to Release",
  issue: "Quantity to Issue",
  return: "Quantity to Return",
  transfer: "Quantity to Transfer",
  adjustment: "Counted Quantity",
};
const dates = {
  receipt: "Received Date",
  reserve: "Reservation Date",
  issue: "Issue Date",
  return: "Return Date",
  transfer: "Transfer Date",
  adjustment: "Count Date",
  release: "Release Date",
};
const confirmations = {
  receipt: "Goods receipt recorded",
  reserve: "Reservation recorded",
  release: "Reservation released",
  issue: "Stock issue recorded",
  return: "Unused stock returned",
  transfer: "Stock transfer recorded",
  adjustment: "Awaiting authorization",
};
const roundStock = (value) => Math.round(value * 10000) / 10000;
const remaining = (row) => row.remaining ?? roundStock(row.quantity - row.issued - row.released);
const reservationNumber = (row) => row.number || `RES-${row._id.slice(-8).toUpperCase()}`;
const realLocation = (id) => id && id !== "unassigned" ? id : undefined;

const StockPreview = styled.div`
  background: var(--color-offwhite);
  border: 1px solid var(--color-gray-light);
  border-radius: 8px;
  padding: 12px 14px;
  strong {
    display: block;
    font-size: 20px;
    margin-block: 4px;
  }
  &[data-after] {
    background: ${maintenanceTone("blue").background};
    color: ${maintenanceTone("blue").text};
  }
  html[data-theme="dark"] &[data-after] {
    background: ${maintenanceTone("blue", "dark").background};
    color: ${maintenanceTone("blue", "dark").text};
  }
`;
const ImpactPanel = styled(Panel)`
  margin-bottom: 10px;
  > p:last-child { margin-bottom: 0; }
`;
const MovementPanel = styled(Panel)`
  padding: 18px;
  h2 { margin-bottom: 16px; }
`;
const ConfirmActions = styled(Actions)`
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
`;
const ImpactArrow = styled(ArrowDown)`
  display: block;
  margin: 5px auto;
  color: var(--color-navy);
`;

function StockPreviewPair({ warehouse, before, after, afterLabel, unit }) {
  const m = useCopy();
  const stock = (balance) => balance && (
    <Muted>
      {roundStock(balance.onHand - balance.reserved)} {m("available")} · {balance.reserved} {m("reserved")}
    </Muted>
  );
  return (
    <>
      <StockPreview>
        <Muted>{warehouse} · {m("Current stock")}</Muted>
        <strong>{before.onHand} {unit}</strong>
        {stock(before)}
      </StockPreview>
      <ImpactArrow size={20} aria-hidden="true" />
      <StockPreview data-after="">
        <Muted>{afterLabel}</Muted>
        <strong>{after ? `${after.onHand} ${unit}` : "—"}</strong>
        {stock(after)}
      </StockPreview>
    </>
  );
}

export default function StockMovement() {
  const { id, operation } = useParams();
  const { browse, manage } = useMaintenanceAccess("warehouse");
  const m = useCopy();
  const resource = useResource(`/warehouse/parts/${id}`, {}, browse);
  if (!browse || !manage || !labels[operation])
    return (
      <ErrorBox>{m("Access to this operation has not been granted")}</ErrorBox>
    );
  return (
    <ResourceState resource={resource}>
      {resource.data?.data && (
        <MovementForm
          key={`${id}:${operation}`}
          data={resource.data.data}
          type={operation}
        />
      )}
    </ResourceState>
  );
}
function MovementForm({ data, type }) {
  const m = useCopy();
  const { user } = useMaintenanceAccess("warehouse");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const taskId = canManageMaintenance(user, "tasks") ? params.get("workOrder") : null;
  const directIssue = Boolean(taskId && type === "issue");
  const part = data.part;
  const warehouses = useResource("/warehouse/warehouses", { limit: 100 });
  const issues = useResource(
    `/warehouse/parts/${part._id}/returnable-issues`,
    { limit: 100 },
    type === "return",
  );
  const tasks = useResource(
    "/tasks",
    { limit: 100 },
    type === "reserve" && canManageMaintenance(user, "tasks"),
    true,
  );
  const request = useRef({ payload: "", key: crypto.randomUUID() });
  const formRef = useRef(null);
  const submitted = useRef(null);
  const [saved, setSaved] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [file, setFile] = useState(null);
  const [values, setValues] = useState({
    warehouse: part.defaultWarehouse || data.balances[0]?.warehouse?._id || "",
    destination: "",
    location: "unassigned",
    destinationLocation: "",
    reason: "",
    reasonExplanation: "",
    recipient: "",
    quantity: "",
    movementDate: new Date().toLocaleDateString("en-CA", {
      timeZone: readSelectedTimezone(),
    }),
    referenceType: "",
    reference: "",
    notes: "",
    reservation: "",
    sourceIssue: "",
    task: taskId || "",
  });
  const [manageLocation, setManageLocation] = useState("");
  const [fullRelease, setFullRelease] = useState(false);
  const [viewReservation, setViewReservation] = useState(false);
  const sourceLocations = useResource(
    `/warehouse/warehouses/${values.warehouse}/locations`, {}, Boolean(values.warehouse),
  );
  const destinationLocations = useResource(
    `/warehouse/warehouses/${values.destination}/locations`, {}, Boolean(type === "transfer" && values.destination),
  );
  const change = (name, value) => {
    if (["quantity", "warehouse", "reservation"].includes(name)) setFullRelease(false);
    const reservation = name === "reservation" && data.reservations.find((row) => row._id === value);
    setValues((old) => ({
      ...old,
      [name]: value,
      ...(name === "warehouse" && {
        reservation: "",
        ...(type !== "return" && { sourceIssue: "" }),
        location: "unassigned",
        ...(old.destination === value && { destination: "", destinationLocation: "" }),
      }),
      ...(name === "destination" && { destinationLocation: "" }),
      ...(name === "reason" && { reasonExplanation: "" }),
      ...(name === "reservation" && {
        quantity: type === "issue" && reservation
          ? String(Math.floor(remaining(reservation)) || "") : "",
      }),
    }));
  };
  const balance = data.balances.find(
    (row) => row.warehouse?._id === values.warehouse,
  ) || { onHand: 0, reserved: 0, reorderPoint: 0 };
  const reservationRequired = ["issue", "release"].includes(type) && !directIssue;
  const selectedReservation = data.reservations.find((row) => row._id === values.reservation);
  const reservationRemaining = selectedReservation ? remaining(selectedReservation) : undefined;
  const sourceId = reservationRequired ? selectedReservation?.location?._id : realLocation(values.location);
  const locationBalance = sourceId
    ? balance.locations?.find((row) => String(row.location) === String(sourceId)) || { onHand: 0, reserved: 0 }
    : balance.unassigned || { onHand: balance.onHand, reserved: balance.reserved };
  const amount = fullRelease ? reservationRemaining || 0 : Number(values.quantity) || 0;
  const delta =
    type === "adjustment"
      ? amount - locationBalance.onHand
      : ["receipt", "return"].includes(type)
        ? amount
        : ["issue", "transfer"].includes(type)
          ? -amount
          : 0;
  const reservedDelta = type === "reserve" ? amount : reservationRequired ? -amount : 0;
  const futureOnHand = roundStock(balance.onHand + delta);
  const futureReserved = roundStock(balance.reserved + reservedDelta);
  const available = roundStock(futureOnHand - futureReserved);
  const exceedsReservation = reservationRemaining !== undefined && amount > reservationRemaining;
  const invalidStock = futureOnHand < 0 || futureReserved < 0 || available < 0 ||
    roundStock(locationBalance.onHand + delta - locationBalance.reserved - reservedDelta) < 0;
  const original = issues.data?.data?.find((issue) => issue._id === values.sourceIssue);
  const exceedsIssue = type === "return" && original && amount > original.remaining;
  const min = type === "adjustment" ? 0 : 1;
  const invalidQuantity = !fullRelease && (
    !/^\d+$/.test(String(values.quantity)) || amount < min || amount > 1e9
  );
  const reasonRequired = ["reserve", "release", "adjustment"].includes(type);
  const missing = !values.warehouse || !values.movementDate ||
    (reservationRequired && !selectedReservation) ||
    (type === "transfer" && (!values.destination || !values.destinationLocation)) ||
    (type === "return" && !original) ||
    (type === "issue" && !values.recipient.trim()) ||
    (reasonRequired && (!values.reason || (values.reason === "Other" && !values.reasonExplanation.trim())));
  const quantityError = invalidQuantity
    ? m(min === 0 ? "Enter a nonnegative whole number." : "Enter a whole number of 1 or more.")
    : exceedsReservation ? m("Quantity exceeds the remaining reservation")
      : exceedsIssue ? m("Quantity exceeds the remaining returnable stock")
        : invalidStock ? m("Insufficient available stock") : "";
  const sourceOptions = [
    { _id: "unassigned", name: m("Unassigned location") },
    ...(sourceLocations.data?.data || []),
  ].map(({ _id, name }) => {
    const row = _id === "unassigned" ? balance.unassigned || balance :
      balance.locations?.find((entry) => String(entry.location) === _id);
    const stock = roundStock((row?.onHand || 0) - (row?.reserved || 0));
    return { value: _id, label: `${name} · ${stock} ${part.unit}`, stock };
  }).filter((option) => type !== "reserve" || option.stock >= 1);
  const destinationOptions = [
    { value: "unassigned", label: m("Unassigned location") },
    ...optionsFrom(destinationLocations.data?.data),
  ];
  const validLocations = (reservationRequired || sourceOptions.some(({ value }) => value === values.location)) &&
    (type !== "transfer" || destinationOptions.some(({ value }) => value === values.destinationLocation));
  const invalid = Boolean(missing || !validLocations || quantityError || (type === "adjustment" && delta === 0));
  const showPreview = Boolean(String(values.quantity) !== "" && !quantityError &&
    values.warehouse && (!reservationRequired || selectedReservation) &&
    validLocations && (type !== "return" || original));

  const sourceLabel = warehouses.data?.data?.find((row) => row._id === values.warehouse)?.name;
  const destinationLabel = warehouses.data?.data?.find((row) => row._id === values.destination)?.name;
  const partPath = `/spare-parts/${part._id}`;
  const returnPath = taskId ? `/tasks/${taskId}` : partPath;
  const complete = () => {
    const movement = submitted.current;
    navigate(returnPath, directIssue ? { state: { stockMovement: {
      id: movement._id, quantity: movement.quantity, unit: part.unit,
    } } } : undefined);
  };
  const headerBalance = saved?.result || balance;
  const destinationBalance = data.balances.find(
    (row) => row.warehouse?._id === values.destination,
  ) || { onHand: 0, reserved: 0 };
  const field = (name, label, config = {}) => (
    <Field
      key={name}
      field={{ name, label, ...config }}
      error={name === "quantity" && values.quantity !== "" ? quantityError : undefined}
      value={values[name]}
      onChange={(value) => change(name, value)}
    />
  );
  const reservationOptions = data.reservations
    .filter(
      (row) =>
        row.warehouse?._id === values.warehouse &&
        remaining(row) > 0,
    )
    .map((row) => ({
      value: row._id,
      label: `${reservationNumber(row)} · ${formatDate(row.createdAt)} · ${row.task?.title || row.reason || row.reference || "—"}`,
    }));
  const dismissError = () => {
    setError("");
    if (!submitted.current)
      requestAnimationFrame(() => formRef.current?.elements.quantity?.focus({ preventScroll: true }));
  };
  const submitActions = (
        <ConfirmActions>
          <Button as={Link} to={returnPath}>{m("Cancel")}</Button>
          <Button type="submit" $primary disabled={busy || (!submitted.current && invalid)}>
            {m(busy ? "Saving…" : submitted.current ? "Retry attachment upload" :
              type === "adjustment" ? "Submit for authorization" : type === "issue" ? "Issue Stock" : "Confirm")}
          </Button>
        </ConfirmActions>
  );
  return (
    <Page>
      <Back to={returnPath}>
        <ArrowLeft size={14} />
        {m(taskId ? "Back to Work Order" : "Back to Part")}
      </Back>
      <Header>
        <div>
          <h1>{m(labels[type])}</h1>
        </div>
      </Header>
      <Panel
        style={{ background: "#000048", color: "white", marginBottom: 30 }}
      >
        <Grid $columns="minmax(0, 1fr) minmax(0, 1fr)">
          <div>
            <h2>{part.name}</h2>
            <p style={{ color: "#b9c9eb", margin: 0 }}>
              {part.sku} · {part.category}
            </p>
          </div>
          <Definition $columns={3} style={{ margin: 0 }}>
            {[
              ["On Hand", headerBalance.onHand],
              ["Reserved", headerBalance.reserved],
              ["Available", headerBalance.onHand - headerBalance.reserved],
            ].map(([label, value]) => (
              <div key={label}>
                <dd style={{ fontSize: 24 }}>
                  {value} {part.unit}
                </dd>
                <dt style={{ color: "#b9c9eb", marginTop: 8 }}>{m(label)}</dt>
              </div>
            ))}
          </Definition>
        </Grid>
      </Panel>
      {!submitted.current && (
        <Panel>
          <h2>{m("Movement Type")}</h2>
          <Actions>
            {Object.entries(labels).map(([value, label]) => (
              <Button
                key={value}
                as={Link}
                to={`/spare-parts/${part._id}/movements/${value}`}
                aria-current={type === value ? "page" : undefined}
                $primary={type === value}
              >
                {m(label)}
              </Button>
            ))}
          </Actions>
        </Panel>
      )}
      <form ref={formRef}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || saved || (!submitted.current && invalid)) return;
          setBusy(true);
          setError("");
          try {
            if (!submitted.current) {
              const signature = JSON.stringify({ values, fullRelease });
              if (request.current.payload && request.current.payload !== signature)
                request.current.key = crypto.randomUUID();
              request.current.payload = signature;
              const input = {
                part: part._id,
                warehouse: values.warehouse,
                notes: values.notes,
                idempotencyKey: request.current.key,
              };
              let result;
              if (type === "adjustment") {
                result = await service.save("/warehouse/adjustments", {
                  ...input,
                  countedQuantity: Number(values.quantity),
                  countDate: values.movementDate,
                  reference: values.reference,
                  referenceType: values.referenceType,
                  location: realLocation(values.location),
                  reason: values.reason,
                  reasonExplanation: values.reasonExplanation || undefined,
                });
              } else if (directIssue) {
                result = await service.save(`/warehouse/work-orders/${taskId}/issue`, {
                  ...input, location: realLocation(values.location), quantity: amount,
                  recipient: values.recipient, movementDate: values.movementDate,
                });
              } else
                result = await service.save("/warehouse/movements", {
                  ...input,
                  type,
                  ...(fullRelease ? { fullRelease: true } : { quantity: amount }),
                  movementDate: values.movementDate,
                  ...(reservationRequired ? {} : { location: realLocation(values.location) }),
                  reason: values.reason || undefined,
                  reasonExplanation: values.reasonExplanation || undefined,
                  recipient: values.recipient || undefined,
                  referenceType: values.referenceType,
                  reference: values.reference,
                  ...(type === "transfer"
                    ? {
                        destination: values.destination,
                        destinationLocation: realLocation(values.destinationLocation),
                      }
                    : {}),
                  ...(["issue", "release"].includes(type)
                    ? { reservation: values.reservation }
                    : {}),
                  ...(type === "return"
                    ? { sourceIssue: values.sourceIssue }
                    : {}),
                  ...(type === "reserve" && values.task
                    ? { task: values.task }
                    : {}),
                });
              submitted.current = result.data;
            }
            if (file)
              await service.save(
                `/warehouse/${type === "adjustment" ? "adjustments" : "movements"}/${submitted.current._id}/attachments`,
                asFormData({ file }),
              );
            setSaved(submitted.current);
          } catch (err) {
            setError(maintenanceError(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {[warehouses, issues, tasks, sourceLocations, destinationLocations]
          .filter((resource) => resource.error)
          .map((resource, index) => (
            <ErrorBox role="alert" key={index}>
              {resource.error}{" "}
              <Button type="button" onClick={resource.reload}>
                {m("Retry")}
              </Button>
            </ErrorBox>
          ))}
        <Grid $columns="minmax(0,1.78fr) minmax(300px,1fr)">
          <MovementPanel>
            <h2>{m(detailHeadings[type])}</h2>
            <fieldset
              disabled={busy || Boolean(submitted.current)}
              style={{ padding: 0, border: 0, minWidth: 0 }}
            >
              <FormGrid>
                {field("warehouse", "Warehouse", {
                  required: true, searchable: true,
                  options: optionsFrom(warehouses.data?.data),
                })}
                {reservationRequired ? (
                  <Field field={{ name: "reservationLocation", label: "Storage Location", readOnly: true }}
                    value={selectedReservation?.location?.name || selectedReservation?.storageLocation || m("Unassigned location")} />
                ) : field("location", "Storage Location", {
                  required: true, searchable: true, disabled: !values.warehouse,
                  actions: [{ label: m("Manage Storage Locations"), onClick: () => setManageLocation(values.warehouse) }],
                  options: sourceOptions,
                })}
                {type === "transfer" && (
                  <>
                    {field("destination", "Destination Warehouse", {
                      required: true, searchable: true,
                      options: optionsFrom(
                        (warehouses.data?.data || []).filter(
                          (row) => row._id !== values.warehouse,
                        ),
                      ),
                    })}
                    {field(
                      "destinationLocation",
                      "Destination Storage Location",
                      { required: true, searchable: true, disabled: !values.destination,
                        actions: [{ label: m("Manage Storage Locations"), onClick: () => setManageLocation(values.destination) }],
                        options: destinationOptions },
                    )}
                  </>
                )}
                {reservationRequired && field("reservation", "Reservation", {
                  required: true, wide: true, searchable: true, options: reservationOptions,
                })}
                {reservationRequired && selectedReservation && (
                  <Actions>
                    <Button type="button" onClick={() => setViewReservation(true)}>{reservationNumber(selectedReservation)}</Button>
                    <Muted>{m(type === "issue" ? "Remaining to issue" : "Remaining to release")}: {reservationRemaining} {part.unit}</Muted>
                    {type === "release" && <Button type="button" onClick={() => {
                      setFullRelease(true);
                      setValues((old) => ({ ...old, quantity: String(reservationRemaining) }));
                    }}>{m("Release full remaining quantity")}</Button>}
                  </Actions>
                )}
                {type === "return" &&
                  field("sourceIssue", "Original Issue", {
                    required: true,
                    wide: true, searchable: true,
                    options: (issues.data?.data || [])
                      .map((row) => ({
                        value: row._id,
                        label: [formatDate(row.movementDate || row.createdAt), row.recipient, row.reference || row._id.slice(-8), `${row.remaining} ${part.unit}`].filter(Boolean).join(" · "),
                      })),
                  })}
                {field("quantity", quantityLabels[type], {
                  suffix: part.unit,
                  whole: true, min, readOnly: fullRelease,
                  required: true,
                })}
                {field("movementDate", dates[type], {
                  type: "date",
                  required: true,
                })}
                {type === "issue" && field("recipient", "Recipient", { required: true, maxLength: 200 })}
                {
                  <>
                    {field("referenceType", "Reference Type", {
                      options: (type === "adjustment"
                        ? ["Cycle Count", "Stock Count", "Other"]
                        : [
                            "Purchase Order",
                            "Work Order",
                            "Fault Report",
                            "Other",
                          ]
                      ).map((value) => ({ value, label: m(value) })),
                    })}
                    {field("reference", "Reference Number")}
                  </>
                }
                {type === "reserve" &&
                  canManageMaintenance(user, "tasks") &&
                  field("task", "Work Order", {
                    wide: true,
                    options: optionsFrom(tasks.data?.data, "title"),
                  })}
                {reasonRequired && field("reason", "Reason", {
                  required: true, wide: true,
                  options: {
                    reserve: ["Planned maintenance", "Corrective maintenance", "Other"],
                    release: ["No longer needed", "Work order cancelled", "Reserved by mistake", "Other"],
                    adjustment: ["Cycle Count", "Stock Count", "Other"],
                  }[type],
                })}
                {reasonRequired && values.reason === "Other" && field("reasonExplanation", "Specify reason", {
                  required: true, type: "textarea", wide: true, maxLength: 2000,
                })}
                {field("notes", "Notes", { type: "textarea", wide: true })}
              </FormGrid>
            </fieldset>
            {!saved && (
              <>
                <h3 style={{ marginTop: 24 }}>{m("Attachment")}</h3>
                <FileDrop file={file} onChange={setFile} compact />
              </>
            )}
            {submitted.current && !saved && (
              <p>
                {m(
                  "The movement is saved. Retry to finish uploading its attachment.",
                )}
              </p>
            )}
          </MovementPanel>
          <div>
          <ImpactPanel>
            <h2>{m("Stock Impact")}</h2>
            <p>{m("Preview before confirming")}</p>
            <StockPreviewPair warehouse={sourceLabel || m("Warehouse")} before={balance}
              after={showPreview ? { onHand: futureOnHand, reserved: futureReserved } : null}
              afterLabel={m(type === "adjustment" ? "After authorization" : "After movement")}
              unit={part.unit} />
            {type === "transfer" && values.destination && (
              <div style={{ marginBlockStart: 12 }}>
                <StockPreviewPair warehouse={destinationLabel || m("Destination Warehouse")}
                  before={destinationBalance} after={showPreview ? {
                    onHand: roundStock(destinationBalance.onHand + amount), reserved: destinationBalance.reserved,
                  } : null} afterLabel={m("After movement")} unit={part.unit} />
              </div>
            )}
            <Actions style={{ justifyContent: "space-between" }}>
              <strong>{m("Stock health")}</strong>
              <Badge
                $status={(showPreview ? available : balance.onHand - balance.reserved) <= balance.reorderPoint ? "high" : "current"}
              >
                {m((showPreview ? available : balance.onHand - balance.reserved) <= balance.reorderPoint ? "Low Stock" : "Healthy")}
              </Badge>
            </Actions>
            <p style={{ marginTop: 18 }}>
              {m("Reorder Point")}: {balance.reorderPoint} {part.unit}
            </p>
            {type === "adjustment" && (
              <p>
                {m(
                  "Stock changes only after another permitted manager or administrator approves.",
                )}
              </p>
            )}
          </ImpactPanel>
          {!saved && submitActions}
          </div>
        </Grid>
      </form>
      {manageLocation && (
        <ManageWarehouseOptions title="Manage Storage Locations" warehouse={manageLocation}
          onClose={() => setManageLocation("")}
          onChanged={() => { sourceLocations.reload(); destinationLocations.reload(); }} />
      )}
      {saved && (
        <Modal title={m(confirmations[type])} onClose={complete} preserveScroll>
          <Actions><CheckCircle color="#287a5a" /><strong>{saved.quantity} {part.unit}</strong></Actions>
          <p>{m(type === "adjustment" ? "Stock changes only after another permitted manager or administrator approves." : "This movement is available in Movement History.")}</p>
          <p>{type === "reserve" && saved.reservation ? reservationNumber({ _id: saved.reservation }) : saved._id}</p>
          <Actions style={{ justifyContent: "flex-end" }}>
            <Button type="button" $primary onClick={complete}>{m(directIssue ? "Back to Work Order" : "Back to Part")}</Button>
          </Actions>
        </Modal>
      )}
      {error && (
        <Modal title={`${m(labels[type])} · ${m("Unable to save")}`} onClose={dismissError} preserveScroll>
          <ErrorBox role="alert">{error}</ErrorBox>
          <Actions style={{ justifyContent: "flex-end" }}>
            <Button type="button" onClick={dismissError}>{m("Close")}</Button>
          </Actions>
        </Modal>
      )}
      {viewReservation && selectedReservation && (
        <Modal title={reservationNumber(selectedReservation)} onClose={() => setViewReservation(false)}>
          <Definition>
            <dt>{m("Date")}</dt><dd>{formatDate(selectedReservation.createdAt, true)}</dd>
            <dt>{m("Warehouse")}</dt><dd>{selectedReservation.warehouse?.name}</dd>
            <dt>{m("Storage Location")}</dt><dd>{selectedReservation.location?.name || selectedReservation.storageLocation || m("Unassigned location")}</dd>
            <dt>{m("Reason")}</dt><dd>{selectedReservation.reason || selectedReservation.reference || "—"}</dd>
            <dt>{m("Work Order")}</dt>
            <dd>{selectedReservation.task?._id ? <Link to={`/tasks/${selectedReservation.task._id}`}>{selectedReservation.task.title}</Link> : "—"}</dd>
            <dt>{m("Remaining")}</dt><dd>{reservationRemaining} {part.unit}</dd>
          </Definition>
        </Modal>
      )}
    </Page>
  );
}
MovementForm.propTypes = {
  data: PropTypes.object.isRequired,
  type: PropTypes.string.isRequired,
};
