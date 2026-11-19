"use client";

import { Bar } from "react-chartjs-2";

import "@/components/charts/chart-setup";

type TopProductsChartProps = {
  labels: string[];
  values: number[];
};

export function TopProductsChart({ labels, values }: TopProductsChartProps) {
  const compactLabels = labels.map((label) =>
    label.length > 22 ? `${label.slice(0, 22).trimEnd()}…` : label,
  );

  return (
    <Bar
      data={{
        labels: compactLabels,
        datasets: [
          {
            label: "Unidades vendidas",
            data: values,
            backgroundColor: ["#947c64", "#93a79f", "#cba18f", "#f1d4a9", "#e0d2bd"],
            borderRadius: 14,
            borderSkipped: false,
            maxBarThickness: 44,
            categoryPercentage: 0.72,
            barPercentage: 0.9,
          },
        ],
      }}
      options={{
        responsive: true,
        maintainAspectRatio: false,
        layout: {
          padding: {
            top: 8,
            right: 10,
            left: 8,
            bottom: 2,
          },
        },
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            callbacks: {
              title: (items) => {
                const index = items[0]?.dataIndex ?? 0;
                return labels[index] ?? "";
              },
            },
          },
        },
        scales: {
          x: {
            grid: {
              display: false,
            },
            ticks: {
              color: "#657773",
              maxRotation: 0,
              minRotation: 0,
              autoSkip: false,
              font: {
                size: 11,
              },
            },
          },
          y: {
            grid: {
              color: "rgba(61, 85, 81, 0.10)",
            },
            ticks: {
              color: "#657773",
              precision: 0,
            },
            beginAtZero: true,
          },
        },
      }}
    />
  );
}
