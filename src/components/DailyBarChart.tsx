import React, {useEffect, useRef} from 'react';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Legend,
  LinearScale,
  Tooltip,
} from 'chart.js';
import {DailyMatrixRow} from '../types/recon';

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend);

interface DailyBarChartProps {
  dailySub: DailyMatrixRow[];
  dailyNonSub: DailyMatrixRow[];
}

export const DailyBarChart: React.FC<DailyBarChartProps> = ({dailySub, dailyNonSub}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (chartRef.current) {
      chartRef.current.destroy();
    }

    const labels = dailySub.map(r => r.Tanggal);
    const tjSeries = dailySub.map((r, i) => r.TJ_Total_Nominal + (dailyNonSub[i]?.TJ_Total_Nominal || 0));
    const ptSeries = dailySub.map((r, i) => r.Partner_Nominal + (dailyNonSub[i]?.Partner_Nominal || 0));

    chartRef.current = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Aplikasi TJ (Adjusted)',
            data: tjSeries,
            backgroundColor: '#2563eb',
            borderRadius: 4,
          },
          {
            label: 'Settled & Dibayar ke TJ',
            data: ptSeries,
            backgroundColor: '#0d9488',
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {position: 'top'},
        },
        scales: {
          y: {beginAtZero: true},
        },
      },
    });

    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [dailySub, dailyNonSub]);

  return (
    <div className="h-[260px] w-full">
      <canvas ref={canvasRef} />
    </div>
  );
};
