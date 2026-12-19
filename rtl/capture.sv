// A short real VCD with register writes at the timestamp of each posedge.
// Select +mode=0 (reference), +mode=1 (lost replacement) or +mode=2 (replay).
`timescale 1ns/1ps
module capture;
    reg clk = 0, rst = 1, iv = 0, ready = 0;
    reg [7:0] din = 0;
    reg [2:0] mode;
    wire ir, ov;
    wire [7:0] dout;
    slice dut (.*);

    integer m, edge_number;
    initial begin
        if (!$value$plusargs("mode=%d", m)) m = 1;
        if (m < 0 || m > 2) $fatal(1, "expect mode 0, 1 or 2");
        mode = m;
        $dumpfile("trace.vcd");
        $dumpvars(0, capture);
        for (edge_number = 0; edge_number < 6; edge_number = edge_number + 1) begin
            rst = edge_number == 0;
            iv = edge_number > 0 && edge_number < 5;
            ready = !rst;
            din = iv ? edge_number * 11 : 0;
            #5;
            clk = 1;
            #5;
            clk = 0;
        end
        $finish;
    end
endmodule
