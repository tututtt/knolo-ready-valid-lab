// One registered slot. Each nonzero mode deliberately changes one behavior.
// The mode is a test input, not a proposed implementation parameter.
module slice(
    input wire clk, rst, iv, ready,
    input wire [7:0] din,
    input wire [2:0] mode,
    output wire ir,
    output reg ov,
    output reg [7:0] dout
);
    assign ir = !ov || (ready && mode != 5);

    always @(posedge clk) begin
        if (rst) begin
            if (mode != 4) ov <= 0;
        end else if (ir) begin
            ov <= iv && !(mode == 1 && ov);
            if (iv && !(mode == 2 && ov)) dout <= din;
        end else if (mode == 3 && iv) begin
            dout <= din;
        end
    end
endmodule

module tb;
    reg clk = 0, rst, iv, ready;
    reg [7:0] din;
    reg [2:0] mode;
    wire ir, ov;
    wire [7:0] dout;
    slice dut (.*);

    integer m, repeat_data, flush, mask, cycle, item;
    initial begin
        for (m = 0; m < 6; m = m + 1)
        for (repeat_data = 0; repeat_data < 2; repeat_data = repeat_data + 1)
        for (flush = 0; flush < 2; flush = flush + 1)
        for (mask = 0; mask < 64; mask = mask + 1) begin
            $display("@ %0d %0d %0d %0d", m, repeat_data, flush, mask);
            item = 0;
            // Force a clean start before enabling any fault. The optional
            // second reset then exercises a reset while the slot is full.
            for (cycle = 0; cycle <= 16; cycle = cycle + 1) begin
                mode = cycle == 0 ? 0 : m;
                rst = cycle == 0 || (flush && cycle == 3);
                iv = !rst && item < 4;
                din = iv ? (repeat_data ? 11 : (item + 1) * 11) : 0;
                ready = !rst && (cycle > 6 || mask[cycle - 1]);
                #1;
                // Sample settled pins before the active edge. Data on
                // invalid lanes and all handshake pins on reset are masked.
                $display("%0d,%0d,%0d,%0d,%0d,%0d,%0d", rst, iv,
                         rst ? 0 : ir, din, rst ? 0 : ov, ready,
                         rst || !ov ? 0 : dout);
                if (iv && ir) item = item + 1;
                clk = 1;
                #1;
                clk = 0;
            end
        end
    end
endmodule
