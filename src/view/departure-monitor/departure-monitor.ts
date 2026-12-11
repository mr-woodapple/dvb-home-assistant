import { css, html, LitElement, nothing, TemplateResult } from "lit";
import { Task } from '@lit/task';
import { customElement, property, state } from "lit/decorators.js";
import { fetchDepartures } from "services/api-service";
import { Departure, StationMonitorRequest } from "types/types";
import { convertMsJSONDate } from "utils/helper";

import "./departure-entry.ts"
import * as Icons from "../../assets/icons"

const RETRY_DELAY = 60_000;
const MIN_REFRESH_DELAY = 5_000;
const MAX_REFRESH_DELAY = 2_147_483_647;

type DepartureResult = { stopId: string; data: StationMonitorRequest; fetchedAt: Date };

/**
 * Departure monitor element, queries data for a given station 
 * at the current time. Shows line, destination and time of departure.
 * 
 * @param stopId Id of the station to query data for. 
 */
@customElement("departure-monitor")
export class DepartureMonitor extends LitElement {

  @property() stopId: string = "";
  @property({ attribute: false }) platforms: string[] = [];
  @property({ attribute: false }) retrievedDepartureLimit?: number;
  @property({ attribute: false }) displayedDepartureLimit?: number;
  @property({ attribute: false }) showLastUpdated = true;

  @state() private lastResult?: DepartureResult;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private hasConnected = false;

  private _fetchDepartures = new Task(this, {
    args: () => [this.stopId, this.retrievedDepartureLimit] as const,
    task: async ([stopId, retrievedDepartureLimit], { signal }): Promise<DepartureResult> => {
      this.clearRefreshTimer();
      const data = await fetchDepartures({ stopId, retrievedDepartureLimit, signal });
      signal.throwIfAborted();
      const result = { stopId, data, fetchedAt: new Date() };
      this.lastResult = result;
      return result;
    },
    onComplete: ({ data }) => {
      if (!this.isConnected) return;
      const expiration = data.ExpirationTime ? convertMsJSONDate(data.ExpirationTime).getTime() : 0;
      const delay = expiration > 0 && Number.isFinite(expiration)
        ? Math.min(MAX_REFRESH_DELAY, Math.max(MIN_REFRESH_DELAY, expiration - Date.now()))
        : RETRY_DELAY;
      this.scheduleRefresh(delay);
    },
    onError: () => {
      if (this.isConnected) this.scheduleRefresh(RETRY_DELAY);
    }
  });

  connectedCallback() {
    super.connectedCallback();
    if (this.hasConnected) void this._fetchDepartures.run();
    this.hasConnected = true;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.clearRefreshTimer();
    this._fetchDepartures.abort();
  }

  private clearRefreshTimer() {
    if (this.refreshTimer !== undefined) clearTimeout(this.refreshTimer);
    this.refreshTimer = undefined;
  }

  private scheduleRefresh(delay: number) {
    this.clearRefreshTimer();
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      if (this.isConnected) void this._fetchDepartures.run();
    }, delay);
  }

  static styles = css`
    .station-header {
      display: flex;
      flex-direction: row;
      gap: 1rem;
      align-items: center;
      margin: 0 0 2rem 0;

      .station-name {
        margin: 0;
        font-weight: bold;
        font-size: var(--ha-font-size-3xl)
      }

      .last-updated {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.8em;
        color: var(--secondary-text-color);
      }

      .spinner {
        display: inline-block;
        width: 0.9em;
        height: 0.9em;
        border: 2px solid var(--secondary-text-color);
        border-top-color: transparent;
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
        /* Keep the spinner in the layout while hidden so the text never moves */
        visibility: hidden;
      }

      .spinner.is-pending {
        visibility: visible;
      }
    }

    .departures {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }
  `

  private getPlatformFilter(): Set<string> {
    return new Set(
      this.platforms
        .map((platform) => platform.trim())
        .filter((platform) => platform.length > 0)
    );
  }

  private getDisplayedDepartureLimit(): number {
    if (this.displayedDepartureLimit === undefined || isNaN(this.displayedDepartureLimit)) {
      return 5;
    }
    const truncated = Math.trunc(this.displayedDepartureLimit);
    return truncated >= 1 ? truncated : 5;
  }

  private getDisplayedDepartures(result: StationMonitorRequest, platformFilter: Set<string>): Departure[] {
    const departures = result.Departures ?? [];
    const matchingDepartures = platformFilter.size === 0
      ? departures
      : departures.filter((departure) => {
        const platformName = departure.Platform?.Name?.trim();
        return platformName !== undefined && platformFilter.has(platformName);
      });

    return matchingDepartures.slice(0, this.getDisplayedDepartureLimit());
  }

  private renderResult({ data: result, fetchedAt }: DepartureResult, error?: unknown, pending = false): TemplateResult {
    const platformFilter = this.getPlatformFilter();
    const departures = this.getDisplayedDepartures(result, platformFilter);

    return html`
      <div>
        <div class="station-header">
          <svg xmlns="http://www.w3.org/2000/svg" height="40" viewBox="0 0 74 74">
            ${Icons.Station}
          </svg>
          <span class="station-name">${result.Name ?? "Station unbekannt"}</span>
          ${this.showLastUpdated
            ? html`<span class="last-updated"><span class="spinner${pending ? " is-pending" : ""}" aria-hidden="true"></span>Zuletzt aktualisiert: ${fetchedAt.toLocaleString("de-DE")}</span>`
            : nothing}
        </div>

        <div class="departures">
          ${departures.map(departure => html`
            <departure-entry .departure=${departure}></departure-entry>
          `)}
          ${departures.length === 0
            ? html`<div>${platformFilter.size > 0
              ? "Keine Abfahrten für die gewählten Bahnsteige."
              : "Keine bevorstehenden Abfahrten."}</div>`
            : nothing}
        </div>
        ${error !== undefined ? html`<div class="error">${error}</div>` : nothing}
      </div>
    `;
  }

  render() {
    const cachedResult = this.lastResult?.stopId === this.stopId ? this.lastResult : undefined;

    return html`
      <div class="departure-monitor">
        ${this._fetchDepartures.render({
          initial: () => html`<div>Loading data...</div>`,
          pending: () => cachedResult ? this.renderResult(cachedResult, undefined, true) : html`<div>Loading data...</div>`,
          complete: (result: DepartureResult) => this.renderResult(result),
          error: (e) => cachedResult ? this.renderResult(cachedResult, e) : html`<div class="error">${e}</div>`
        })}
      </div>
    `
  }
}