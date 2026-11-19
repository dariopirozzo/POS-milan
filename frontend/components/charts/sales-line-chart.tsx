"use client";

import { Line } from "react-chartjs-2";

import "@/components/charts/chart-setup";

type SalesLineChartProps = {
  labels: string[];
  values: number[];
};

export function SalesLineChart({ labels, values }: SalesLineChartProps) {
  return (
    <Line
      data={{
        labels,
        datasets: [
          {
            label: "Ventas",
            data: values,
            borderColor: "#88674c",
            backgroundColor: "rgba(148, 124, 100, 0.18)",
            fill: true,
            pointBackgroundColor: "#513d30",
            pointBorderColor: "#ffffff",
            pointHoverRadius: 5,
            pointRadius: 3,
            tension: 0.38,
          },
        ],
      }}
      options={{
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: false,
          },
        },
        scales: {
          x: {
            grid: {
              display: false,
            },
            ticks: {
              color: "#657773",
            },
          },
          y: {
            grid: {
              color: "rgba(61, 85, 81, 0.10)",
            },
            ticks: {
              color: "#657773",
            },
          },
        },
      }}
    />
  );
}
