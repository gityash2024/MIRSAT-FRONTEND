import { useState, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ChevronDown, Check } from "lucide-react";
import styled from "styled-components";
import { Combobox, ComboboxButton, ComboboxInput, ComboboxOption, ComboboxOptions } from "@headlessui/react";
import ManageWarehouseOptions from "./ManageWarehouseOptions";
import {
  maintenanceService as service,
  asFormData,
  maintenanceError,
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
  ResourceState,
  Definition,
  FormDialog,
  Label,
  useCopy,
  useMaintenanceAccess,
  canManageMaintenance,
  useResource,
  optionsFrom,
} from "./shared";
import { ImagePicker, DocumentQueue, FormSteps } from "./ProfileFields";

const PartSection = styled(Panel)`
  margin-bottom: 0;
  ${(p) => p.$editing && `
    border: 0;
    padding: 0;
    background: transparent;
    margin-block-start: 28px;
  `}
`;
const PartSections = styled.div`
  display: grid;
  gap: ${(p) => p.$editing ? 0 : 16}px;
`;
const ModelOption = styled(ComboboxOption)`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  cursor: pointer;
  &[data-focus] { background: var(--color-offwhite); }
  & > span {
    display: grid;
    place-items: center;
    flex: 0 0 18px;
    height: 18px;
    border: 1px solid var(--color-gray-medium);
    border-radius: 4px;
  }
  &[data-selected] > span {
    background: var(--color-navy);
    color: white;
    border-color: var(--color-navy);
  }
`;
export default function PartEditor() {
  const { id } = useParams();
  const m = useCopy();
  const { user, manage } = useMaintenanceAccess("warehouse");
  const resource = useResource(
    id ? `/warehouse/parts/${id}` : null,
    {},
    manage && Boolean(id),
  );
  if (!manage)
    return (
      <ErrorBox>{m("Access to this module has not been granted")}</ErrorBox>
    );
  return id ? (
    <ResourceState resource={resource}>
      {resource.data?.data && (
        <Editor
          key={id}
          data={resource.data.data}
          canDocuments={canManageMaintenance(user, "documents")}
        />
      )}
    </ResourceState>
  ) : (
    <Editor canDocuments={canManageMaintenance(user, "documents")} />
  );
}
function Editor({ data, canDocuments }) {
  const m = useCopy();
  const navigate = useNavigate();
  const part = data?.part;
  const [values, setValues] = useState({
    name: "",
    sku: "",
    category: "",
    status: "active",
    manufacturer: "",
    manufacturerPartNumber: "",
    unit: "",
    compatibleAssetType: "",
    compatibleEquipmentModels: [],
    openingLocation: "unassigned",
    defaultWarehouse: "",
    storageLocation: "",
    initialQuantity: "",
    unitCost: "",
    description: "",
    ...Object.fromEntries(
      Object.entries(part || {}).filter(([key]) =>
        [
          "name",
          "sku",
          "category",
          "status",
          "manufacturer",
          "manufacturerPartNumber",
          "unit",
          "compatibleAssetType",
          "compatibleEquipmentModels",
          "defaultWarehouse",
          "storageLocation",
          "unitCost",
          "description",
        ].includes(key),
      ),
    ),
  });
  const [image, setImage] = useState(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [files, setFiles] = useState([]);
  const uploaded = useRef(new Set());
  const receiptKey = useRef(crypto.randomUUID());
  const [savedId, setSavedId] = useState(part?._id);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const warehouses = useResource("/warehouse/warehouses", { limit: 100 });
  const types = useResource("/asset-types", {}, true, true);
  const catalog = useResource("/warehouse/catalog");
  const catalogData = catalog.data?.data || {};
  const [addEntry, setAddEntry] = useState(null);
  const [manageEntry, setManageEntry] = useState(null);
  const [modelSearch, setModelSearch] = useState("");
  const [entriesSaved, setEntriesSaved] = useState([]);
  const locations = useResource(
    `/warehouse/warehouses/${values.defaultWarehouse}/locations`, {},
    Boolean(!part && values.defaultWarehouse),
  );
  const editing = Boolean(part);
  const openingInvalid = !/^\d+$/.test(values.initialQuantity) || Number(values.initialQuantity) < 1 ||
    Number(values.initialQuantity) > 1e9;
  const invalid = !values.name.trim() || !values.category || !values.unit ||
    (values.unitCost !== "" && (!Number.isFinite(Number(values.unitCost)) || Number(values.unitCost) < 0 || Number(values.unitCost) > 1e12)) ||
    (!editing && (!values.manufacturer || !values.defaultWarehouse || !values.openingLocation || openingInvalid));

  const stock = (data?.balances || []).reduce(
    (sum, row) => sum + row.onHand,
    0,
  );
  const change = (name, value) =>
    setValues((old) => ({
      ...old, [name]: value,
      ...(name === "defaultWarehouse" && { openingLocation: "unassigned" }),
    }));
  const field = (name, label, config = {}) => (
    <Field
      key={name}
      field={{ name, label, ...config }}
      value={values[name] ?? ""}
      onChange={(value) => change(name, value)}
    />
  );
  const managed = (name, label, type, config = {}) => {
    const configEntries = [...(catalogData[type] || []), ...entriesSaved.filter((entry) => entry.type === type)];
    const valuesByName = new Map(configEntries.filter((entry) => !entry.inactive || entry.name === part?.[name]).map((entry) => [
      entry.name, entry.abbreviation ? `${entry.name} (${entry.abbreviation})` : entry.name,
    ]));
    if (part?.[name] && !valuesByName.has(part[name])) valuesByName.set(part[name], part[name]);
    const manageTitle = { unit: "Manage Units", manufacturer: "Manage Manufacturers", category: "Manage Categories" }[type];
    return field(name, label, {
      required: type !== "manufacturer" || !editing,
      searchable: true,
      placeholder: { category: "Search or select a category", manufacturer: "Search or select a manufacturer", unit: "Search or select a unit" }[type],
      actions: config.disabled ? [] : [
        { label: m({ unit: "Add unit", manufacturer: "Add manufacturer", category: "Add category" }[type]), onClick: () => setAddEntry({ name, label, type }) },
        { label: m(manageTitle), onClick: () => setManageEntry({ type, name, title: manageTitle }) },
      ],
      options: [...valuesByName].map(([value, entryLabel]) => ({ value, label: entryLabel })),
      ...config,
    });
  };
  const models = [...new Set([...(catalogData.equipmentModels || []), ...values.compatibleEquipmentModels])];
  return (
    <Page>
      <Back to={part ? `/spare-parts/${part._id}` : "/spare-parts"}>
        <ArrowLeft size={14} />
        {m("Back to Spare Parts & Warehouse")}
      </Back>
      <Header>
        <div>
          <h1>{m(editing ? "Edit Spare Part" : "Add Spare Part")}</h1>
          {editing && <p>{m("Update the spare part record and storage information.")}</p>}
        </div>
      </Header>
      {editing && (
        <FormSteps first="Part Information" second="Stock & Documents" />
      )}
      {warehouses.error && (
        <ErrorBox role="alert">
          {warehouses.error}{" "}
          <Button type="button" onClick={warehouses.reload}>
            {m("Retry")}
          </Button>
        </ErrorBox>
      )}
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || invalid) return;
          setBusy(true);
          setError("");
          try {
            const { initialQuantity, openingLocation, ...metadata } = values;
            const payload = {
              ...metadata,
              defaultWarehouse: metadata.defaultWarehouse || null,
              unitCost:
                metadata.unitCost === "" ? 0 : Number(metadata.unitCost),
            };
            if (!payload.sku) delete payload.sku;
            let nextId = savedId;
            if (!nextId) {
              const response = await service.save("/warehouse/parts", payload);
              nextId = response.data._id;
              setSavedId(nextId);
            } else
              await service.save(
                `/warehouse/parts/${nextId}`,
                payload,
                "patch",
              );
            if (!editing && Number(initialQuantity) > 0)
              await service.save("/warehouse/movements", {
                type: "receipt",
                part: nextId,
                warehouse: values.defaultWarehouse,
                quantity: Number(initialQuantity),
                ...(openingLocation !== "unassigned" && { location: openingLocation }),
                reference: "Opening stock",
                notes: "Initial stock recorded when adding the spare part",
                idempotencyKey: receiptKey.current,
              });
            if (image)
              await service.save(
                `/warehouse/parts/${nextId}/image`,
                asFormData({ file: image }),
              );
            else if (editing && removeImage)
              await service.save(
                `/warehouse/parts/${nextId}/image`,
                {},
                "delete",
              );
            for (const entry of files)
              if (!uploaded.current.has(entry.key)) {
                await service.save(
                  "/documents",
                  asFormData({
                    file: entry.file,
                    title: entry.file.name.replace(/\.[^.]+$/, ""),
                    category: "Manuals",
                    part: nextId,
                  }),
                );
                uploaded.current.add(entry.key);
              }
            navigate(`/spare-parts/${nextId}`, {
              state: {
                success: editing
                  ? "Spare part updated successfully"
                  : "Spare part added successfully",
              },
            });
          } catch (err) {
            setError(maintenanceError(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Grid $columns="minmax(0,1.91fr) minmax(300px,1fr)">
          <PartSections as={editing ? Panel : "div"} $editing={editing}>
          <PartSection as={editing ? "div" : "section"} $editing={editing}>
            <h2>{m("Basic Information")}</h2>
            {editing && <p>{m("Required identification data for the spare part.")}</p>}
            <FormGrid>
              {field("name", "Part Name", {
                required: true,
                placeholder: "Enter part name",
                disabled: Boolean(savedId) && !editing,
              })}
              {field("sku", "Part Number", {
                placeholder: "Generated automatically",
                disabled: Boolean(savedId) || !editing,
              })}
              {managed("category", "Part Category", "category", { disabled: Boolean(savedId) && !editing })}
              {field("status", "Status", {
                options: ["active", "inactive"].map((value) => ({
                  value,
                  label: m(value === "active" ? "Active" : "Inactive"),
                })),
                disabled: Boolean(savedId) && !editing,
              })}
            </FormGrid>
          </PartSection>
          <PartSection as={editing ? "div" : "section"} $editing={editing}>
            <h2>{m("Part Details")}</h2>
            {editing && <p>{m("Manufacturer and purchasing reference information.")}</p>}
            <FormGrid>
              {field("manufacturerPartNumber", "Manufacturer Part No.", { placeholder: "Enter manufacturer part number" })}
              {managed("manufacturer", "Manufacturer", "manufacturer", { disabled: Boolean(savedId) && !editing })}
              {managed("unit", "Unit of Measure", "unit", { disabled: Boolean(savedId) && !editing })}
              {field("compatibleAssetType", "Compatible Asset Type", {
                placeholder: "Select asset type",
                options: (types.data?.data || []).map((type) => ({
                  value: type.name,
                  label: type.name,
                })),
              })}
            </FormGrid>
            <Label style={{ marginBlockStart: 16 }}>
              {m("Compatible Equipment Models")}
              <Combobox multiple value={values.compatibleEquipmentModels}
                onChange={(next) => change("compatibleEquipmentModels", next)} onClose={() => setModelSearch("")}>
                <div style={{ position: "relative" }}>
                  <ComboboxInput aria-label={m("Search equipment models")}
                    placeholder={values.compatibleEquipmentModels.join(", ") || m("Search and select models")}
                    onChange={(event) => setModelSearch(event.target.value)} style={{ paddingInlineEnd: 40 }} />
                  <ComboboxButton type="button" aria-label={m("Compatible Equipment Models")}
                    style={{ position: "absolute", insetInlineEnd: 12, insetBlock: 8, border: 0, background: "transparent" }}><ChevronDown size={16} /></ComboboxButton>
                </div>
                <ComboboxOptions anchor="bottom start" modal={false} portal
                  style={{ zIndex: 10020, width: "var(--input-width)", background: "var(--color-panel, white)", border: "1px solid #ccd8ea", borderRadius: 8, maxHeight: 240 }}>
                  {models.filter((model) => model.toLowerCase().includes(modelSearch.trim().toLowerCase())).map((model) => (
                    <ModelOption key={model} value={model}>
                      <span aria-hidden="true">{values.compatibleEquipmentModels.includes(model) && <Check size={13} />}</span>
                      {model}
                    </ModelOption>
                  ))}
                </ComboboxOptions>
              </Combobox>
            </Label>
          </PartSection>
          <PartSection as={editing ? "div" : "section"} $editing={editing}>
            <h2>
              {m(editing ? "Stock & Storage" : "Initial Stock & Storage")}
            </h2>
            {editing && <p>{m("Current stock is read-only. Use stock movements to change balances.")}</p>}
            <FormGrid>
              {field("defaultWarehouse", "Warehouse", {
                required: !editing, searchable: true,
                placeholder: "Select Warehouse",
                options: optionsFrom(warehouses.data?.data),
                disabled: Boolean(savedId) && !editing,
              })}
              {editing ? field("storageLocation", "Storage Location", { readOnly: true }) : field("openingLocation", "Storage Location", {
                searchable: true, required: true, disabled: !values.defaultWarehouse || Boolean(savedId),
                placeholder: "Search or select a storage location",
                actions: [{ label: m("Manage Storage Locations"), onClick: () => setManageEntry({
                  warehouse: values.defaultWarehouse, title: "Manage Storage Locations",
                }) }],
                options: [{ value: "unassigned", label: m("Unassigned location") }, ...optionsFrom(locations.data?.data)],
              })}
              {editing ? (
                <Definition>
                  <div>
                    <dt>{m("Current Stock")}</dt>
                    <dd>
                      {stock} {part.unit}
                    </dd>
                  </div>
                </Definition>
              ) : (
                field("initialQuantity", "Initial Quantity", {
                  whole: true,
                  min: 1,
                  required: true,
                  placeholder: "e.g. 6",
                  disabled: Boolean(savedId),
                  step: 1,
                })
              )}
              {field("unitCost", "Unit Cost", { type: "number", min: 0, placeholder: "e.g. 25" })}
            </FormGrid>
            <div style={{ marginTop: 28 }}>
              {field("description", "Notes", { type: "textarea", wide: true, placeholder: "Add optional notes" })}
            </div>
          </PartSection>
          </PartSections>
          <div>
            <Panel>
              <h2>{m("Part Image")}</h2>
              <p>{m("Upload a clear image of the spare part.")}</p>
              <ImagePicker
                file={image}
                onChange={setImage}
                currentPath={
                  !removeImage && part?.image
                    ? `/warehouse/parts/${part._id}/image`
                    : undefined
                }
                revision={part?.updatedAt}
                onRemove={() => setRemoveImage(true)}
              />
            </Panel>
            {canDocuments && (
              <Panel>
                <h2>{m("Part Documents")}</h2>
                <p>
                  {m(
                    "Store manuals and technical documents linked to this part.",
                  )}
                </p>
                <DocumentQueue
                  files={files}
                  onChange={setFiles}
                  title="Upload part documents"
                />
              </Panel>
            )}
            {error && (
              <ErrorBox role="alert">
                {savedId && !editing && (
                  <p>
                    {m(
                      "The part is saved. Retry to finish its stock, image, or document uploads.",
                    )}
                  </p>
                )}
                {error}
              </ErrorBox>
            )}
            <Actions style={{ justifyContent: "flex-end", marginTop: 28 }}>
              <Button
                as={Link}
                to={part ? `/spare-parts/${part._id}` : "/spare-parts"}
              >
                {m("Cancel")}
              </Button>
              <Button type="submit" $primary disabled={busy || invalid}>
                {m(
                  busy
                    ? "Saving…"
                    : editing
                      ? "Save Changes"
                      : "Add Spare Part",
                )}
              </Button>
            </Actions>
          </div>
        </Grid>
      </form>
      {manageEntry && <ManageWarehouseOptions {...manageEntry} onClose={() => setManageEntry(null)}
        onChanged={({ previous, value, inactive, deleted }) => {
          if (manageEntry.warehouse) {
            locations.reload();
            if (inactive || deleted) change("openingLocation", "unassigned");
          } else {
            catalog.reload();
            setEntriesSaved([]);
            if (values[manageEntry.name] === previous)
              change(manageEntry.name, inactive || deleted ? (part?.[manageEntry.name] || "") : value);
          }
        }} />}
      {addEntry && (
        <FormDialog
          title={{ unit: "Add Unit", manufacturer: "Add Manufacturer", category: "Add Category" }[addEntry.type]}
          fields={[
            { name: "name", label: addEntry.label, required: true, maxLength: addEntry.type === "unit" ? 30 : 200 },
            ...(addEntry.type === "unit" ? [
              { name: "abbreviation", label: "Abbreviation", required: true, maxLength: 30 },
              { name: "precision", label: "Decimal Places", required: true, type: "number", min: 0, max: 4, step: 1 },
            ] : []),
          ]}
          onClose={() => setAddEntry(null)}
          onSubmit={async (input) => {
            const result = await service.save("/warehouse/catalog", { ...input, type: addEntry.type });
            setEntriesSaved((old) => [...old, result.data]);
            change(addEntry.name, result.data.name);
            catalog.reload();
          }}
        />
      )}
    </Page>
  );
}
import PropTypes from "prop-types";
Editor.propTypes = { data: PropTypes.object, canDocuments: PropTypes.bool };
