using System.ComponentModel;
using System.Runtime.InteropServices;

internal static class ThermalPrinter
{
    internal const int RowBytes = 48; // 384 dots.
    private const int RowsPerBand = 128;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private sealed class Document
    {
        public string Name = "POS Milan - ticket";
        public string? OutputFile = null;
        public string DataType = "RAW";
    }

    [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool OpenPrinter(string name, out IntPtr printer, IntPtr defaults);

    [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern uint StartDocPrinter(IntPtr printer, uint level, [In] Document document);

    [DllImport("winspool.drv", ExactSpelling = true, SetLastError = true)]
    private static extern bool WritePrinter(IntPtr printer, byte[] data, uint length, out uint written);

    [DllImport("winspool.drv", ExactSpelling = true, SetLastError = true)]
    private static extern bool EndDocPrinter(IntPtr printer);

    [DllImport("winspool.drv", ExactSpelling = true)]
    private static extern bool AbortPrinter(IntPtr printer);

    [DllImport("winspool.drv", ExactSpelling = true)]
    private static extern bool ClosePrinter(IntPtr printer);

    internal static bool CanOpen(string name)
    {
        if (string.IsNullOrWhiteSpace(name) || !OpenPrinter(name, out var printer, IntPtr.Zero))
            return false;

        ClosePrinter(printer);
        return true;
    }

    internal static uint Print(string name, byte[] raster)
    {
        if (!OpenPrinter(name, out var printer, IntPtr.Zero))
            throw new Win32Exception(Marshal.GetLastWin32Error());

        try
        {
            var job = StartDocPrinter(printer, 1, new Document());
            if (job == 0)
                throw new Win32Exception(Marshal.GetLastWin32Error());

            try
            {
                Write(printer, [0x1B, 0x40]); // ESC @: initialize.
                for (var offset = 0; offset < raster.Length;)
                {
                    var rows = Math.Min(RowsPerBand, (raster.Length - offset) / RowBytes);
                    var band = new byte[8 + rows * RowBytes];
                    // GS v 0: print one 1-bit raster band at native resolution.
                    band[0] = 0x1D;
                    band[1] = 0x76;
                    band[2] = 0x30;
                    band[4] = RowBytes;
                    band[6] = (byte)rows;
                    Buffer.BlockCopy(raster, offset, band, 8, rows * RowBytes);
                    Write(printer, band);
                    offset += rows * RowBytes;
                }
                Write(printer, [0x1B, 0x4A, 64]); // ESC J: feed 8 mm for manual tear.
                if (!EndDocPrinter(printer))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                return job;
            }
            catch
            {
                AbortPrinter(printer);
                throw;
            }
        }
        finally
        {
            ClosePrinter(printer);
        }
    }

    private static void Write(IntPtr printer, byte[] data)
    {
        if (!WritePrinter(printer, data, (uint)data.Length, out var written))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        if (written != (uint)data.Length)
            throw new InvalidOperationException("Windows recibio solo parte del ticket.");
    }
}
