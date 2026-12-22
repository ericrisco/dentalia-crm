"use client";

import { ArrowDown, ArrowUp, Copy, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import {
  ActionButton,
  ActionForm,
  CheckboxField,
  CheckboxGroup,
  FormFooter,
  FormGrid,
  SelectField,
  SubmitButton,
  TextField,
} from "@/components/ui/form";
import { Notice } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import {
  type ApiScope,
  CHANNELS,
  LEAD_SOURCES,
  RECALL_TYPES,
  type Role,
  ROLES,
  SPECIALTIES,
  UNITS,
  VAT_REGIMES,
} from "@/lib/domain";
import * as actions from "./actions";

export function ChairDialog({ chair }: { chair?: { id: string; name: string; isActive: boolean } }) {
  const t = useTranslations("settings");
  const c = useTranslations("common");
  return (
    <Dialog
      title={chair ? t("editRoom") : t("addRoom")}
      trigger={
        <Button size={chair ? "sm" : "md"} variant={chair ? "ghost" : "primary"}>
          {chair ? c("edit") : t("addRoom")}
        </Button>
      }
    >
      <ActionForm action={actions.saveChairAction.bind(null, chair?.id ?? null)} success={c("saved")}>
        <TextField
          name="name"
          label={t("roomName")}
          hint={t("roomHint")}
          defaultValue={chair?.name}
          maxLength={60}
          autoFocus
        />
        {chair ? (
          <CheckboxField name="isActive" label={t("roomActive")} defaultChecked={chair.isActive} />
        ) : null}
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

/** Move up and Move down for one room of the list. After a move, focus stays with the room that moved. */
export function ChairOrderButtons({
  chair,
  index,
  count,
}: {
  chair: { id: string; name: string };
  index: number;
  count: number;
}) {
  const t = useTranslations("settings");
  const pressed = useRef<"up" | "down" | null>(null);
  const up = useRef<HTMLButtonElement>(null);
  const down = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // The fresh list moves this row, and the browser drops focus from a button it moves.
    const direction = pressed.current;
    if (!direction) return;
    pressed.current = null;
    const [same, other] = direction === "up" ? [up.current, down.current] : [down.current, up.current];
    (same && !same.disabled ? same : other)?.focus();
  }, [index]);
  const button = (direction: "up" | "down", disabled: boolean) => {
    const label = t(direction === "up" ? "moveUp" : "moveDown");
    const props = {
      ref: direction === "up" ? up : down,
      size: "icon" as const,
      variant: "ghost" as const,
      title: label,
      "aria-label": `${label}: ${chair.name}`,
      children: direction === "up" ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />,
    };
    return disabled ? (
      <Button {...props} disabled />
    ) : (
      <ActionButton
        {...props}
        action={actions.moveChairAction.bind(null, chair.id, direction)}
        success={t("roomMoved", { name: chair.name, position: direction === "up" ? index : index + 2 })}
        onClick={() => {
          pressed.current = direction;
        }}
      />
    );
  };
  return (
    <>
      {button("up", index === 0)}
      {button("down", index === count - 1)}
    </>
  );
}

function useRoleOptions(isOwner: boolean) {
  const roles = useTranslations("enums.role");
  const t = useTranslations("settings");
  return ROLES.map((value) => ({
    value,
    label: roles(value),
    hint: t(`roleHints.${value}`),
    disabled: value === "owner" && !isOwner,
  }));
}

export function InviteDialog({ isOwner }: { isOwner: boolean }) {
  const t = useTranslations("settings");
  const c = useTranslations("common");
  const options = useRoleOptions(isOwner);
  return (
    <Dialog
      wide
      title={t("invite")}
      description={t("inviteHint")}
      trigger={
        <Button variant="primary">
          <Plus aria-hidden /> {t("invite")}
        </Button>
      }
    >
      <ActionForm action={actions.inviteAction} success={t("invited")}>
        <FormGrid>
          <TextField name="name" label={c("name")} maxLength={120} autoFocus />
          <TextField name="email" type="email" label={c("email")} />
        </FormGrid>
        <CheckboxGroup name="roles" legend={t("roles")} hint={t("rolesHint")} options={options} />
        <FormFooter>
          <SubmitButton>{t("sendInvite")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function RolesDialog({
  user,
  isOwner,
}: {
  user: { id: string; name: string; roles: Role[] };
  isOwner: boolean;
}) {
  const t = useTranslations("settings");
  const c = useTranslations("common");
  const options = useRoleOptions(isOwner);
  return (
    <Dialog
      wide
      title={t("changeRoles")}
      description={user.name}
      trigger={
        <Button size="sm" variant="ghost">
          {t("changeRoles")}
        </Button>
      }
    >
      <ActionForm action={actions.rolesAction.bind(null, user.id)} success={c("saved")}>
        <CheckboxGroup
          name="roles"
          legend={t("roles")}
          hint={t("rolesHint")}
          options={options}
          defaultValue={user.roles}
        />
        {!isOwner && user.roles.includes("owner") ? <input type="hidden" name="roles" value="owner" /> : null}
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function DeactivateDialog({ user }: { user: { id: string; name: string } }) {
  const t = useTranslations("settings");
  return (
    <Dialog
      title={t("deactivateTitle", { name: user.name })}
      description={t("deactivateBody")}
      trigger={
        <Button size="sm" variant="ghost">
          {t("deactivate")}
        </Button>
      }
    >
      <ActionForm action={actions.userActiveAction.bind(null, user.id, false)} success={t("deactivated")}>
        <FormFooter>
          <SubmitButton variant="danger">{t("deactivate")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export interface ProcedureValues {
  id: string;
  code: string;
  nameEn: string;
  nameEs: string;
  specialty: string;
  unit: string;
  durationMinutes: number;
  sessions: number;
  hygienistAllowed: boolean;
  labRequired: boolean;
  vatRegime: string;
  recallType: string | null;
  recallMonths: number | null;
  isActive: boolean;
}

export function ProcedureDialog({ procedure }: { procedure?: ProcedureValues }) {
  const t = useTranslations("settings");
  const c = useTranslations("common");
  const enums = useTranslations("enums");
  return (
    <Dialog
      wide
      title={procedure ? t("editProcedure") : t("addProcedure")}
      trigger={
        <Button size={procedure ? "sm" : "md"} variant={procedure ? "ghost" : "primary"}>
          {procedure ? c("edit") : t("addProcedure")}
        </Button>
      }
    >
      <ActionForm action={actions.saveProcedureAction.bind(null, procedure?.id ?? null)} success={c("saved")}>
        <FormGrid>
          <TextField name="nameEs" label={t("nameEs")} defaultValue={procedure?.nameEs} maxLength={120} />
          <TextField name="nameEn" label={t("nameEn")} defaultValue={procedure?.nameEn} maxLength={120} />
          <TextField name="code" label={t("code")} defaultValue={procedure?.code} maxLength={16} />
          <SelectField
            name="specialty"
            label={t("specialty")}
            defaultValue={procedure?.specialty}
            options={SPECIALTIES.map((value) => ({ value, label: enums(`specialty.${value}`) }))}
          />
          <SelectField
            name="unit"
            label={t("unit")}
            hint={t("unitHint")}
            defaultValue={procedure?.unit}
            options={UNITS.map((value) => ({ value, label: enums(`unit.${value}`) }))}
          />
          <SelectField
            name="vatRegime"
            label={t("vat")}
            defaultValue={procedure?.vatRegime}
            options={VAT_REGIMES.map((value) => ({ value, label: enums(`vatRegime.${value}`) }))}
          />
          <TextField
            name="durationMinutes"
            type="number"
            min={5}
            max={480}
            step={5}
            label={t("durationMinutes")}
            defaultValue={procedure?.durationMinutes ?? 45}
          />
          <TextField
            name="sessions"
            type="number"
            min={1}
            max={60}
            label={t("sessions")}
            defaultValue={procedure?.sessions ?? 1}
          />
          <SelectField
            name="recallType"
            label={t("recallAfter")}
            hint={t("recallAfterHint")}
            optional
            placeholder={c("none")}
            defaultValue={procedure?.recallType ?? ""}
            options={RECALL_TYPES.map((value) => ({ value, label: enums(`recallType.${value}`) }))}
          />
          <TextField
            name="recallMonths"
            type="number"
            min={1}
            max={60}
            label={t("recallMonths")}
            optional
            defaultValue={procedure?.recallMonths ?? ""}
          />
        </FormGrid>
        <div className="grid grid-cols-1 sm:grid-cols-3">
          <CheckboxField
            name="hygienistAllowed"
            label={t("hygienistAllowed")}
            defaultChecked={procedure?.hygienistAllowed}
          />
          <CheckboxField
            name="labRequired"
            label={t("labRequired")}
            defaultChecked={procedure?.labRequired}
          />
          <CheckboxField
            name="isActive"
            label={t("procedureActive")}
            defaultChecked={procedure?.isActive ?? true}
          />
        </div>
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function PriceListDialog({ today }: { today: string }) {
  const t = useTranslations("settings");
  const c = useTranslations("common");
  return (
    <Dialog
      title={t("addPriceList")}
      description={t("priceListHint")}
      trigger={<Button variant="primary">{t("addPriceList")}</Button>}
    >
      <ActionForm action={actions.createPriceListAction} success={c("saved")}>
        <TextField name="name" label={t("priceListName")} maxLength={80} autoFocus />
        <FormGrid>
          <TextField name="insurerName" label={t("insurerName")} optional maxLength={80} />
          <TextField name="insurerPlan" label={t("insurerPlan")} optional maxLength={80} />
          <TextField name="validFrom" type="date" label={t("validFrom")} defaultValue={today} />
          <TextField name="validTo" type="date" label={t("validTo")} optional />
        </FormGrid>
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function PriceDialog({
  listId,
  procedureId,
  name,
  price,
  included,
}: {
  listId: string;
  procedureId: string;
  name: string;
  price: string;
  included: boolean;
}) {
  const t = useTranslations("settings");
  const c = useTranslations("common");
  return (
    <Dialog
      title={t("setPrice")}
      description={name}
      trigger={
        <Button size="sm" variant="ghost" aria-label={`${t("setPrice")}: ${name}`}>
          {c("edit")}
        </Button>
      }
    >
      <ActionForm action={actions.setPriceAction.bind(null, listId)} success={c("saved")}>
        <input type="hidden" name="procedureId" value={procedureId} />
        <TextField
          name="price"
          label={t("price")}
          hint={t("priceHint")}
          inputMode="decimal"
          defaultValue={price || "0"}
          autoFocus
        />
        <CheckboxField
          name="included"
          label={t("included")}
          hint={t("includedHint")}
          defaultChecked={included}
        />
        <FormFooter>
          <SubmitButton>{c("save")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

export function StepDialog({ templateId }: { templateId: string }) {
  const t = useTranslations("settings");
  const c = useTranslations("common");
  const enums = useTranslations("enums");
  return (
    <Dialog
      title={t("addStep")}
      trigger={
        <Button size="sm">
          <Plus aria-hidden /> {t("addStep")}
        </Button>
      }
    >
      <ActionForm action={actions.addStepAction.bind(null, templateId)} success={c("saved")}>
        <TextField name="title" label={t("stepTitle")} maxLength={120} autoFocus />
        <FormGrid>
          <TextField
            name="offsetDays"
            type="number"
            min={0}
            max={365}
            label={t("stepDays")}
            hint={t("stepDaysHint")}
          />
          <SelectField
            name="channel"
            label={t("stepChannel")}
            options={CHANNELS.map((value) => ({ value, label: enums(`channel.${value}`) }))}
          />
        </FormGrid>
        <SelectField
          name="assigneeRole"
          label={t("stepRole")}
          defaultValue="coordinator"
          options={ROLES.filter((role) => role !== "dpo").map((value) => ({
            value,
            label: enums(`role.${value}`),
          }))}
        />
        <FormFooter>
          <SubmitButton>{c("add")}</SubmitButton>
        </FormFooter>
      </ActionForm>
    </Dialog>
  );
}

/** A secret that is shown once and then only exists where the person puts it. */
function OnceOnly({ label, value, note }: { label: string; value: string; note: string }) {
  const c = useTranslations("common");
  const toast = useToast();
  return (
    <div className="space-y-3">
      <Notice>{note}</Notice>
      <div>
        <p className="mb-1.5 font-medium">{label}</p>
        <div className="flex">
          <code
            className="min-w-0 flex-1 overflow-x-auto rounded-l-control border border-control bg-raised px-3 py-2.5 text-sm whitespace-nowrap"
            tabIndex={0}
          >
            {value}
          </code>
          <Button
            className="rounded-l-none border-l-0"
            onClick={() => void navigator.clipboard.writeText(value).then(() => toast(c("copied")))}
          >
            <Copy aria-hidden /> {c("copy")}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function IntakeDialog({ endpoint }: { endpoint: string }) {
  const t = useTranslations("settings");
  const c = useTranslations("common");
  const sources = useTranslations("enums.leadSource");
  const [created, setCreated] = useState<{ id: string; secret: string } | null>(null);
  return (
    <Dialog
      title={t("addIntake")}
      trigger={<Button variant="primary">{t("addIntake")}</Button>}
      onOpenChange={(open) => (open ? undefined : setCreated(null))}
    >
      {created ? (
        <div className="space-y-4">
          <OnceOnly label={t("intakeSecret")} value={created.secret} note={t("shownOnce")} />
          <OnceOnlyUrl label={t("intakeUrl")} value={`${endpoint}/${created.id}`} />
        </div>
      ) : (
        <ActionForm
          action={actions.createIntakeAction}
          onSuccess={(state) =>
            setCreated(state.status === "ok" ? (state.data as { id: string; secret: string }) : null)
          }
        >
          <TextField
            name="name"
            label={t("intakeName")}
            hint={t("intakeNameHint")}
            maxLength={80}
            autoFocus
          />
          <SelectField
            name="source"
            label={t("intakeSource")}
            defaultValue="web_form"
            options={LEAD_SOURCES.map((value) => ({ value, label: sources(value) }))}
          />
          <FormFooter>
            <SubmitButton>{c("add")}</SubmitButton>
          </FormFooter>
        </ActionForm>
      )}
    </Dialog>
  );
}

function OnceOnlyUrl({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1.5 font-medium">{label}</p>
      <code
        className="block overflow-x-auto rounded-control border border-control bg-raised px-3 py-2.5 text-sm whitespace-nowrap"
        tabIndex={0}
      >
        {value}
      </code>
    </div>
  );
}

const SAFE_SCOPES: ApiScope[] = [
  "leads:read",
  "patients:read-basic",
  "plans:read",
  "appointments:read",
  "tasks:read",
  "drafts:write",
];

export function TokenDialog({ grantable, scopes }: { grantable: ApiScope[]; scopes: readonly ApiScope[] }) {
  const t = useTranslations("settings");
  const names = useTranslations("enums.scope");
  const [token, setToken] = useState<string | null>(null);
  return (
    <Dialog
      wide
      title={t("createToken")}
      description={token ? undefined : t("createTokenHint")}
      trigger={<Button variant="primary">{t("createToken")}</Button>}
      onOpenChange={(open) => (open ? undefined : setToken(null))}
    >
      {token ? (
        <OnceOnly label={t("token")} value={token} note={t("shownOnce")} />
      ) : (
        <ActionForm
          action={actions.createTokenAction}
          onSuccess={(state) =>
            setToken(state.status === "ok" ? (state.data as { token: string }).token : null)
          }
        >
          <FormGrid>
            <TextField
              name="name"
              label={t("tokenName")}
              hint={t("tokenNameHint")}
              maxLength={80}
              autoFocus
            />
            <TextField
              name="expiresInDays"
              type="number"
              min={1}
              max={365}
              label={t("tokenDays")}
              defaultValue={90}
            />
          </FormGrid>
          <CheckboxGroup
            name="scopes"
            legend={t("scopes")}
            hint={t("scopesHint")}
            defaultValue={SAFE_SCOPES.filter((scope) => grantable.includes(scope))}
            options={scopes.map((value) => ({
              value,
              label: names(value),
              hint: value,
              disabled: !grantable.includes(value),
            }))}
          />
          <FormFooter>
            <SubmitButton>{t("createToken")}</SubmitButton>
          </FormFooter>
        </ActionForm>
      )}
    </Dialog>
  );
}

export function RevokeToken({ id, name }: { id: string; name: string }) {
  const t = useTranslations("settings");
  return (
    <ActionButton
      action={actions.revokeTokenAction.bind(null, id)}
      size="sm"
      variant="danger"
      success={t("tokenRevoked")}
      aria-label={`${t("revoke")}: ${name}`}
    >
      {t("revoke")}
    </ActionButton>
  );
}
