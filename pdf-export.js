// Executive Performance Summary & Multi-Page PDF Builder
window.OrderPDF = (() => {
  const STATUS_LABELS = {
    Pending: "Pending",
    FollowUp: "Follow Up",
    Confirmed: "Confirmed",
    ReadyToShip: "Ready to Ship",
    Cancelled: "Cancelled",
    Abandoned: "Abandoned"
  };

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtTaka(num) {
    return `৳${Math.round(Number(num) || 0).toLocaleString("en-US")}`;
  }

  function fmtDateShort(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" });
  }

  function calcNet(order) {
    const p = Number(order.price) || 0;
    const del = Number(order.deliveryFee) || 0;
    const disc = Number(order.discount) || 0;
    return Math.max(0, p + del - disc);
  }

  function computeMetrics(orders) {
    const stats = {
      total: orders.length,
      confirmed: 0,
      readyToShip: 0,
      followUp: 0,
      pending: 0,
      cancelled: 0,
      abandoned: 0,
      abandonedConverted: 0,
      discountedCount: 0,
      totalDiscount: 0,
      regularCount: 0,
      dhakaInCount: 0,
      dhakaOutCount: 0,
      confirmedRevenue: 0,
      activePipelineRevenue: 0,
      totalDeliveryFees: 0
    };

    for (const o of orders) {
      const net = calcNet(o);
      const disc = Number(o.discount) || 0;
      const del = Number(o.deliveryFee) || 0;

      if (o.status === "Confirmed") {
        stats.confirmed++;
        stats.confirmedRevenue += net;
      } else if (o.status === "ReadyToShip") {
        stats.readyToShip++;
        stats.confirmedRevenue += net;
      } else if (o.status === "FollowUp") {
        stats.followUp++;
        stats.activePipelineRevenue += net;
      } else if (o.status === "Pending") {
        stats.pending++;
        stats.activePipelineRevenue += net;
      } else if (o.status === "Cancelled") {
        stats.cancelled++;
      } else if (o.status === "Abandoned") {
        stats.abandoned++;
      }

      if (disc > 0) {
        stats.discountedCount++;
        stats.totalDiscount += disc;
      }
      if (o.regularCustomer) stats.regularCount++;
      if (o.deliveryZone === "inside" || del === 60) stats.dhakaInCount++;
      else if (o.deliveryZone === "outside" || del === 120) stats.dhakaOutCount++;

      if (o.status === "Confirmed" || o.status === "ReadyToShip") {
        stats.totalDeliveryFees += del;
        if (o.abandonedConverted) stats.abandonedConverted++;
      }
    }

    const successful = stats.confirmed + stats.readyToShip;
    stats.conversionRate = stats.total ? ((successful / stats.total) * 100).toFixed(1) : "0.0";
    stats.cancelRate = stats.total ? ((stats.cancelled / stats.total) * 100).toFixed(1) : "0.0";
    return stats;
  }

  function renderKpiBlock(m) {
    const successful = m.confirmed + m.readyToShip;
    return `
      <div class="pdf-kpi-grid">
        <div class="pdf-kpi-box">
          <div class="lbl">Total Handled</div>
          <div class="val">${m.total}</div>
          <div class="sub">Conv: ${m.conversionRate}%</div>
        </div>
        <div class="pdf-kpi-box">
          <div class="lbl">Confirmed + Ship</div>
          <div class="val" style="color:#059669;">${successful}</div>
          <div class="sub">Conf: ${m.confirmed} | Ready: ${m.readyToShip}</div>
        </div>
        <div class="pdf-kpi-box">
          <div class="lbl">Confirmed Sales</div>
          <div class="val" style="color:#2563eb;">${fmtTaka(m.confirmedRevenue)}</div>
          <div class="sub">Incl. delivery ${fmtTaka(m.totalDeliveryFees)}</div>
        </div>
        <div class="pdf-kpi-box">
          <div class="lbl">Discounts Given</div>
          <div class="val" style="color:#0d9488;">${m.discountedCount}</div>
          <div class="sub">Total: ${fmtTaka(m.totalDiscount)}</div>
        </div>
        <div class="pdf-kpi-box">
          <div class="lbl">Follow Up</div>
          <div class="val" style="color:#d97706;">${m.followUp}</div>
          <div class="sub">Pending: ${m.pending}</div>
        </div>
        <div class="pdf-kpi-box">
          <div class="lbl">Cancelled</div>
          <div class="val" style="color:#e11d48;">${m.cancelled}</div>
          <div class="sub">Rate: ${m.cancelRate}%</div>
        </div>
        <div class="pdf-kpi-box">
          <div class="lbl">Abandoned / Bonus</div>
          <div class="val" style="color:#7c3aed;">${m.abandoned} / ${m.abandonedConverted}</div>
          <div class="sub">Converted: ${m.abandonedConverted} 💎</div>
        </div>
        <div class="pdf-kpi-box">
          <div class="lbl">Regular / Delivery</div>
          <div class="val" style="color:#b45309;">${m.regularCount} ★</div>
          <div class="sub">Dhaka: ${m.dhakaInCount} | Out: ${m.dhakaOutCount}</div>
        </div>
      </div>
    `;
  }

  function renderHeader(title, periodText, agentName, pageNum, totalPages) {
    const nowStr = new Date().toLocaleString("en-GB", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
    });
    return `
      <div class="pdf-page-header">
        <div>
          <h1 class="pdf-page-title">${esc(title)}</h1>
          <div class="pdf-page-sub">Period: <strong>${esc(periodText)}</strong> &bull; Executive: <strong>${esc(agentName || "Sales Executive")}</strong></div>
        </div>
        <div style="text-align:right;font-size:10.5px;color:#475569;">
          <div>Generated: ${esc(nowStr)}</div>
          <div style="font-weight:700;color:#2563eb;margin-top:2px;">Page ${pageNum} of ${totalPages}</div>
        </div>
      </div>
    `;
  }

  function renderFooter(pageNum, totalPages) {
    return `
      <div class="pdf-page-footer">
        <span>Personal Performance Log &bull; OrderFlow Desk</span>
        <span>Page ${pageNum} / ${totalPages}</span>
      </div>
    `;
  }

  function renderOrderRowsTable(orders, maxRows) {
    const slice = orders.slice(0, maxRows);
    const omitted = Math.max(0, orders.length - slice.length);

    if (slice.length === 0) {
      return `<div style="padding:18px;border:1px dashed #cbd5e1;border-radius:8px;text-align:center;color:#64748b;font-size:11.5px;">No orders recorded during this period.</div>`;
    }

    const rowsHtml = slice.map((o, idx) => {
      const net = calcNet(o);
      const disc = Number(o.discount) || 0;
      const del = Number(o.deliveryFee) || 0;
      const price = Number(o.price) || 0;
      const phoneDisp = o.phone && String(o.phone).length === 4 ? `•••• ${o.phone}` : (o.phone || "-");
      const flags = [
        o.regularCustomer ? "★ Regular" : "",
        o.abandonedConverted ? "💎 Aband.Bonus" : "",
        o.customerRating ? `${o.customerRating}%` : "",
        disc > 0 ? `Disc ${fmtTaka(disc)}` : ""
      ].filter(Boolean).join(" | ");
      const shortNote = o.notes && o.notes !== "Quick Add" && o.notes !== "Express Quick Add"
        ? (o.notes.length > 42 ? `${o.notes.slice(0, 40)}..` : o.notes)
        : "";
      const amountCol =
        o.deliveryZone === "unspecified" && price === 0 && del === 0
          ? "Log Only"
          : `${fmtTaka(price)} + ${fmtTaka(del)}`;
      const netCol =
        o.deliveryZone === "unspecified" && price === 0 && del === 0 && disc === 0
          ? "-"
          : `<strong>${fmtTaka(net)}</strong>`;
      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${esc(fmtDateShort(o.orderDate || o.createdAt))}</td>
          <td><strong>${esc(o.customerName)}</strong><br/><span style="color:#475569;font-size:9.5px;">${esc(phoneDisp)}</span></td>
          <td>${esc(o.address)}</td>
          <td>${esc(o.product || "Trimmer")}${shortNote ? `<br/><span style="color:#475569;font-size:9px;">${esc(shortNote)}</span>` : ""}</td>
          <td>${amountCol}</td>
          <td>${netCol}${flags ? `<br/><span style="color:#0d9488;font-size:9.5px;">${esc(flags)}</span>` : ""}</td>
          <td><strong>${esc(STATUS_LABELS[o.status] || o.status)}</strong></td>
        </tr>
      `;
    }).join("");

    return `
      <table class="pdf-table">
        <thead>
          <tr>
            <th style="width:24px;">#</th>
            <th style="width:58px;">Date</th>
            <th style="width:120px;">Customer</th>
            <th>Address</th>
            <th style="width:108px;">Product</th>
            <th style="width:82px;">Price+Del</th>
            <th style="width:84px;">Net / Flags</th>
            <th style="width:74px;">Status</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          ${omitted > 0 ? `
            <tr>
              <td colspan="8" style="text-align:center;background:#f8fafc;color:#475569;font-weight:600;">
                + ${omitted} more orders in this period (all totals &amp; counts are fully included in KPI summary above)
              </td>
            </tr>
          ` : ""}
        </tbody>
      </table>
    `;
  }

  function groupOrdersByPeriod(orders, mode) {
    const groups = new Map();
    for (const o of orders) {
      const d = new Date(o.orderDate || o.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      let key = "";
      let sortKey = 0;

      if (mode === "month") {
        key = d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
        sortKey = d.getFullYear() * 100 + d.getMonth();
      } else {
        // Week bucket
        const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        const dayOfWeek = startOfDay.getDay();
        const weekStart = new Date(startOfDay);
        weekStart.setDate(startOfDay.getDate() - dayOfWeek);
        key = `Week of ${weekStart.toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}`;
        sortKey = weekStart.getTime();
      }

      if (!groups.has(key)) {
        groups.set(key, { label: key, sortKey, list: [] });
      }
      groups.get(key).list.push(o);
    }

    return Array.from(groups.values()).sort((a, b) => a.sortKey - b.sortKey);
  }

  function renderBucketBreakdownTable(buckets, colTitle) {
    if (!buckets.length) {
      return `<div style="padding:12px;border:1px dashed #cbd5e1;border-radius:8px;color:#64748b;font-size:11px;">No breakdown data for this range.</div>`;
    }
    const rows = buckets.map((b) => {
      const m = computeMetrics(b.list);
      return `
        <tr>
          <td><strong>${esc(b.label)}</strong></td>
          <td>${m.total}</td>
          <td style="color:#059669;font-weight:700;">${m.confirmed + m.readyToShip}</td>
          <td>${m.followUp + m.pending}</td>
          <td style="color:#e11d48;">${m.cancelled}</td>
          <td style="color:#7c3aed;">${m.abandoned}</td>
          <td>${m.discountedCount} (${fmtTaka(m.totalDiscount)})</td>
          <td>${m.regularCount}</td>
          <td><strong>${fmtTaka(m.confirmedRevenue)}</strong></td>
        </tr>
      `;
    }).join("");

    return `
      <table class="pdf-table">
        <thead>
          <tr>
            <th>${esc(colTitle)}</th>
            <th>Total</th>
            <th>Conf+Ship</th>
            <th>Follow/Pend</th>
            <th>Cancel</th>
            <th>Aband</th>
            <th>Discounted</th>
            <th>Regular</th>
            <th>Confirmed Sales</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // Strictly enforces exact page counts:
  // today -> 1 page, 7days -> 1 page, 30days -> 2 pages, 3months -> 3 pages
  function buildReportPagesHtml(orders, rangeKey, agentName) {
    const m = computeMetrics(orders);
    const sorted = [...orders].sort(
      (a, b) => new Date(b.orderDate || b.createdAt).getTime() - new Date(a.orderDate || a.createdAt).getTime()
    );

    const rangeLabels = {
      today: "Today's Order Summary",
      "7days": "Last 7 Days Summary",
      "30days": "Last 30 Days (1 Month) Summary",
      "3months": "Last 3 Months Summary"
    };

    const periodTitle = rangeLabels[rangeKey] || "Order Summary";

    // 1-PAGE REPORTS: Today & Last 7 Days
    if (rangeKey === "today" || rangeKey === "7days") {
      return {
        pageCount: 1,
        html: `
          <div class="pdf-page">
            <div>
              ${renderHeader("Order Performance Summary", periodTitle, agentName, 1, 1)}
              ${renderKpiBlock(m)}
              <div class="pdf-section-title">Itemized Orders Log (${orders.length} total)</div>
              ${renderOrderRowsTable(sorted, 13)}
            </div>
            ${renderFooter(1, 1)}
          </div>
        `
      };
    }

    // 2-PAGE REPORT: Last 30 Days (1 Month)
    if (rangeKey === "30days") {
      const weeklyBuckets = groupOrdersByPeriod(sorted, "week");
      const regularAndDisc = sorted.filter((o) => o.regularCustomer || (Number(o.discount) || 0) > 0);
      return {
        pageCount: 2,
        html: `
          <div class="pdf-page">
            <div>
              ${renderHeader("Monthly Performance Report", periodTitle, agentName, 1, 2)}
              ${renderKpiBlock(m)}
              <div class="pdf-section-title">Weekly Performance Breakdown</div>
              ${renderBucketBreakdownTable(weeklyBuckets, "Week")}
              <div class="pdf-section-title">Regular &amp; Discounted Highlights (${regularAndDisc.length} orders)</div>
              ${renderOrderRowsTable(regularAndDisc, 6)}
            </div>
            ${renderFooter(1, 2)}
          </div>
          <div class="pdf-page">
            <div>
              ${renderHeader("Monthly Order Log", periodTitle, agentName, 2, 2)}
              <div class="pdf-section-title">Complete Order Details (Most Recent First)</div>
              ${renderOrderRowsTable(sorted, 18)}
            </div>
            ${renderFooter(2, 2)}
          </div>
        `
      };
    }

    // 3-PAGE REPORT: Last 3 Months
    const monthlyBuckets = groupOrdersByPeriod(sorted, "month");
    const regularList = sorted.filter((o) => o.regularCustomer);
    const discountedList = sorted.filter((o) => (Number(o.discount) || 0) > 0);

    return {
      pageCount: 3,
      html: `
        <div class="pdf-page">
          <div>
            ${renderHeader("Quarterly Performance Report", periodTitle, agentName, 1, 3)}
            ${renderKpiBlock(m)}
            <div class="pdf-section-title">Month-by-Month Comparison</div>
            ${renderBucketBreakdownTable(monthlyBuckets, "Month")}
            <div class="pdf-section-title">Delivery Zone &amp; Quality Summary</div>
            <table class="pdf-table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Count / Rate</th>
                  <th>Financial / Operational Note</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Inside Dhaka (৳60)</td>
                  <td><strong>${m.dhakaInCount}</strong> orders</td>
                  <td>Standard Dhaka courier zone</td>
                </tr>
                <tr>
                  <td>Outside Dhaka (৳120)</td>
                  <td><strong>${m.dhakaOutCount}</strong> orders</td>
                  <td>Nationwide courier zone</td>
                </tr>
                <tr>
                  <td>Regular Customers Retained</td>
                  <td><strong>${m.regularCount}</strong> orders</td>
                  <td>Repeat / VIP customer service tracking</td>
                </tr>
                <tr>
                  <td>Discounts Authorized</td>
                  <td><strong>${m.discountedCount}</strong> orders</td>
                  <td>Total discount amount: <strong>${fmtTaka(m.totalDiscount)}</strong></td>
                </tr>
                <tr>
                  <td>Abandoned + Cancelled</td>
                  <td><strong>${m.abandoned + m.cancelled}</strong> orders</td>
                  <td>Abandoned: ${m.abandoned} (Converted Bonus: ${m.abandonedConverted}) | Cancelled: ${m.cancelled} (${m.cancelRate}%)</td>
                </tr>
              </tbody>
            </table>
          </div>
          ${renderFooter(1, 3)}
        </div>
        <div class="pdf-page">
          <div>
            ${renderHeader("Regular Customers & Discounts", periodTitle, agentName, 2, 3)}
            <div class="pdf-section-title">Regular / VIP Customer Orders (${regularList.length})</div>
            ${renderOrderRowsTable(regularList, 8)}
            <div class="pdf-section-title" style="margin-top:14px;">Discounted Orders Log (${discountedList.length})</div>
            ${renderOrderRowsTable(discountedList, 8)}
          </div>
          ${renderFooter(2, 3)}
        </div>
        <div class="pdf-page">
          <div>
            ${renderHeader("Quarterly Detailed Order Log", periodTitle, agentName, 3, 3)}
            <div class="pdf-section-title">Recent &amp; Key Orders (${sorted.length} total in 3 months)</div>
            ${renderOrderRowsTable(sorted, 18)}
          </div>
          ${renderFooter(3, 3)}
        </div>
      `
    };
  }

  async function downloadPdf(containerEl, rangeKey) {
    const pages = Array.from(containerEl.querySelectorAll(".pdf-page"));
    if (!pages.length) return;

    if (!window.html2canvas || !window.jspdf || !window.jspdf.jsPDF) {
      printReport(containerEl.innerHTML);
      return;
    }

    // Render clones inside an unscaled offscreen container so Pixel mobile scaling never shrinks the PDF capture
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;background:#fff;z-index:-1;";
    document.body.appendChild(host);

    try {
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

      for (let i = 0; i < pages.length; i++) {
        const clone = pages[i].cloneNode(true);
        clone.style.transform = "none";
        clone.style.margin = "0";
        host.innerHTML = "";
        host.appendChild(clone);

        const canvas = await window.html2canvas(clone, {
          scale: 2,
          useCORS: true,
          backgroundColor: "#ffffff",
          width: 794,
          height: 1122
        });

        const imgData = canvas.toDataURL("image/jpeg", 0.95);
        if (i > 0) pdf.addPage();
        pdf.addImage(imgData, "JPEG", 0, 0, 210, 297);
      }

      const dateStamp = new Date().toISOString().slice(0, 10);
      pdf.save(`Order_Summary_${rangeKey}_${dateStamp}.pdf`);
    } finally {
      host.remove();
    }
  }

  function printReport(pagesHtml) {
    const printArea = document.getElementById("printArea");
    if (!printArea) return;
    printArea.innerHTML = pagesHtml;
    window.print();
  }

  return {
    buildReportPagesHtml,
    downloadPdf,
    printReport
  };
})();
